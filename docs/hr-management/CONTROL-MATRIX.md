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

| Status | Before (staging at 57d12c6a) | After (staging at d275b726) |
|---|---:|---:|
| WORKS | 3233 | 3142 |
| BROKEN | 165 | 3 |
| DISABLED-WITH-REASON | 17 | 70 |
| DATA-GAP | 0 | 0 |
| MISSING | 0 | 0 |
| DECISION | 0 | 0 |
| CHECK | 16 | 0 |

"Before" was taken before #306–#313 merged. That run also clicked through the home dashboard; "after" checks the dashboard only for the sidebar and page health, so its WORKS count is lower.

## BROKEN after the fixes (3)
- C0263 · assets-analytics · super · button[button] "Office chair" · 00-design-inventory §Assets; owner list 8 Dec · click blocked: type buttons wrapped under the chart. Fix: #314 (auto-merge on)
- C0960 · assets-analytics · admin · button[button] "Office chair" · 00-design-inventory §Assets; owner list 8 Dec · click blocked: type buttons wrapped under the chart. Fix: #314 (auto-merge on)
- C1651 · assets-analytics · hr · button[button] "Office chair" · 00-design-inventory §Assets; owner list 8 Dec · click blocked: type buttons wrapped under the chart. Fix: #314 (auto-merge on)

## Fixed between the two runs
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

## Notes
- The seed now writes two synthetic placeholder files (a 1×1 PNG and an empty PDF) to the backend's local private store, so signature images and signed copies open locally.
- On the home dashboard (outside this scope), "Edit latest announcement" is disabled with its own label as the tooltip rather than a reason.

## All rows (after)
| id | page | role | control | expected (spec) | actual | status |
|---|---|---|---|---|---|---|
| C0001 | people | super | (page) load | 00-design-inventory §People; < 3 s | 983 ms → /analytics/hr/people | WORKS |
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
| C0026 | people | super | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | updates the page | WORKS |
| C0027 | people | super | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C0028 | people | super | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0029 | att-analytics | super | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1088 ms → /analytics/hr/attendance#analytics | WORKS |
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
| C0047 | att-analytics | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0048 | att-analytics | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C0049 | att-analytics | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0050 | att-analytics | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0051 | att-daily | super | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1123 ms → /analytics/hr/attendance#daily | WORKS |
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
| C0070 | att-daily | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0071 | att-daily | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0072 | att-daily | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0073 | att-daily | super | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C0074 | att-daily | super | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0075 | att-daily | super | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0076 | att-daily | super | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C0077 | att-daily | super | button[button] "No record yet 10" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0078 | att-daily | super | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C0079 | att-daily | super | button[button] "Expected 29 0 off today" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0080 | att-daily | super | button[button] "Present 29 −1 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0081 | att-daily | super | button[button] "Came late 0 −4 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0082 | att-daily | super | button[button] "On leave 0 −3 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0083 | att-daily | super | button[button] "No-show 0 0 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0084 | att-daily | super | button[button] "Missing punch-out 0 —" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0085 | att-daily | super | button[button] "Open Aditya Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0086 | att-daily | super | button[button] "Open Alex Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0087 | att-daily | super | button[button] "Open Anika Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0088 | att-daily | super | button[button] "Open Arjun Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0089 | att-daily | super | button[button] "Open Bhavna Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0090 | att-daily | super | button[button] "Open Diya Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0091 | att-daily | super | button[button] "Open Farhan Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0092 | att-daily | super | button[button] "Open Hari Stub's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0093 | att-daily | super | button[button] "Open Harper Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0094 | att-daily | super | button[button] "Open Indra Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0095 | att-daily | super | button[button] "Open Ishaan Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0096 | att-daily | super | button[button] "Open Kavya Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0097 | att-daily | super | button[button] "Open Kiran Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0098 | att-daily | super | button[button] "Open Leela Stub's day" | 00-design-inventory §Attendance view 2 | loads data (4 calls) | WORKS |
| C0099 | att-daily | super | button[button] "Open Manav Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0100 | att-daily | super | button[button] "Open Meera Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0101 | att-daily | super | button[button] "Open Morgan Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0102 | att-daily | super | button[button] "Open Neel Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0103 | att-daily | super | button[button] "Open Pranav Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0104 | att-daily | super | button[button] "Open Ritu Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0105 | att-daily | super | button[button] "Open Sahil Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0106 | att-daily | super | button[button] "Open Sam Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0107 | att-daily | super | button[button] "Open Tanvi Stub's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0108 | att-daily | super | button[button] "Open Tara Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0109 | att-daily | super | button[button] "Open Uday Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0110 | att-daily | super | button[button] "Open Varun Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0111 | att-daily | super | button[button] "Open Vikram Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0112 | att-daily | super | button[button] "Open Yash Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0113 | att-daily | super | button[button] "Open Zoya Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0114 | att-requests | super | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1053 ms → /analytics/hr/attendance#requests | WORKS |
| C0115 | att-requests | super | (page) console errors | none | none | WORKS |
| C0116 | att-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0117 | att-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0118 | att-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0119 | att-requests | super | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0120 | att-requests | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0121 | att-requests | super | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0122 | att-requests | super | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0123 | att-requests | super | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0124 | att-requests | super | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C0125 | att-requests | super | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C0126 | att-requests | super | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C0127 | att-requests | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0128 | att-requests | super | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0129 | att-requests | super | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0130 | att-requests | super | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C0131 | att-requests | super | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0132 | att-requests | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0133 | att-requests | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C0134 | att-requests | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0135 | att-requests | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0136 | att-requests | super | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0137 | att-requests | super | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0138 | att-requests | super | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0139 | att-requests | super | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0140 | att-requests | super | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0141 | att-requests | super | button[button] "Pending" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0142 | att-requests | super | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0143 | att-requests | super | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0144 | att-requests | super | button[button] "All types" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0145 | att-requests | super | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0146 | att-requests | super | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0147 | att-requests | super | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (3 calls) | WORKS |
| C0148 | att-requests | super | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0149 | att-requests | super | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0150 | att-requests | super | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0151 | att-monthly | super | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1090 ms → /analytics/hr/attendance#monthly | WORKS |
| C0152 | att-monthly | super | (page) console errors | none | none | WORKS |
| C0153 | att-monthly | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0154 | att-monthly | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0155 | att-monthly | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0156 | att-monthly | super | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0157 | att-monthly | super | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0158 | att-monthly | super | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0159 | att-monthly | super | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0160 | att-monthly | super | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0161 | att-monthly | super | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C0162 | att-monthly | super | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C0163 | att-monthly | super | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C0164 | att-monthly | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0165 | att-monthly | super | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0166 | att-monthly | super | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0167 | att-monthly | super | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C0168 | att-monthly | super | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0169 | att-monthly | super | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0170 | att-monthly | super | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C0171 | att-monthly | super | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0172 | att-monthly | super | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0173 | att-monthly | super | button[button] "Summary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0174 | att-monthly | super | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0175 | att-monthly | super | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0176 | att-monthly | super | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0177 | att-monthly | super | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0178 | att-monthly | super | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C0179 | att-monthly | super | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0180 | att-monthly | super | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0181 | att-monthly | super | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0182 | att-monthly | super | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0183 | att-monthly | super | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0184 | att-monthly | super | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0185 | att-monthly | super | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0186 | att-monthly | super | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0187 | att-monthly | super | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0188 | att-monthly | super | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0189 | att-monthly | super | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0190 | att-monthly | super | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0191 | att-monthly | super | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0192 | att-monthly | super | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0193 | att-monthly | super | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0194 | att-monthly | super | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0195 | att-monthly | super | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0196 | att-monthly | super | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0197 | att-monthly | super | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0198 | att-monthly | super | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0199 | att-monthly | super | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0200 | att-monthly | super | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0201 | att-monthly | super | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0202 | att-monthly | super | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0203 | att-monthly | super | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0204 | att-monthly | super | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0205 | att-monthly | super | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0206 | att-monthly | super | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0207 | att-monthly | super | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0208 | att-monthly | super | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0209 | att-monthly | super | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0210 | att-monthly | super | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0211 | att-monthly | super | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0212 | att-monthly | super | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0213 | att-monthly | super | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0214 | att-monthly | super | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0215 | att-monthly | super | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0216 | att-monthly | super | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0217 | att-monthly | super | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0218 | att-monthly | super | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0219 | att-monthly | super | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0220 | assets-analytics | super | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1071 ms → /analytics/hr/assets#analytics | WORKS |
| C0221 | assets-analytics | super | (page) console errors | none | none | WORKS |
| C0222 | assets-analytics | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0223 | assets-analytics | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0224 | assets-analytics | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0225 | assets-analytics | super | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0226 | assets-analytics | super | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0227 | assets-analytics | super | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0228 | assets-analytics | super | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0229 | assets-analytics | super | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0230 | assets-analytics | super | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0231 | assets-analytics | super | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0232 | assets-analytics | super | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0233 | assets-analytics | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0234 | assets-analytics | super | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0235 | assets-analytics | super | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0236 | assets-analytics | super | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0237 | assets-analytics | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C0238 | assets-analytics | super | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0239 | assets-analytics | super | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0240 | assets-analytics | super | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0241 | assets-analytics | super | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0242 | assets-analytics | super | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0243 | assets-analytics | super | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0244 | assets-analytics | super | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0245 | assets-analytics | super | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0246 | assets-analytics | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0247 | assets-analytics | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0248 | assets-analytics | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0249 | assets-analytics | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C0250 | assets-analytics | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0251 | assets-analytics | super | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0252 | assets-analytics | super | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0253 | assets-analytics | super | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0254 | assets-analytics | super | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0255 | assets-analytics | super | button[button] "Laptop" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0256 | assets-analytics | super | button[button] "Monitor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0257 | assets-analytics | super | button[button] "Keyboard" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0258 | assets-analytics | super | button[button] "Mouse" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0259 | assets-analytics | super | button[button] "Mobile phone" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0260 | assets-analytics | super | button[button] "SIM card" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0261 | assets-analytics | super | button[button] "Headset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0262 | assets-analytics | super | button[button] "Docking station" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0263 | assets-analytics | super | button[button] "Office chair" | 00-design-inventory §Assets; owner list 8 Dec | click blocked: type buttons wrapped under the chart. Fix: #314 (auto-merge on) | BROKEN |
| C0264 | assets-analytics | super | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0265 | assets-analytics | super | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0266 | assets-analytics | super | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0267 | assets-analytics | super | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0268 | assets-analytics | super | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0269 | assets-register | super | (page) load | 00-design-inventory §Assets register; < 3 s | 1041 ms → /analytics/hr/assets#register | WORKS |
| C0270 | assets-register | super | (page) console errors | none | none | WORKS |
| C0271 | assets-register | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0272 | assets-register | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0273 | assets-register | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0274 | assets-register | super | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0275 | assets-register | super | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0276 | assets-register | super | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0277 | assets-register | super | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0278 | assets-register | super | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0279 | assets-register | super | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C0280 | assets-register | super | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C0281 | assets-register | super | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C0282 | assets-register | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0283 | assets-register | super | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0284 | assets-register | super | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0285 | assets-register | super | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0286 | assets-register | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C0287 | assets-register | super | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0288 | assets-register | super | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0289 | assets-register | super | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0290 | assets-register | super | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0291 | assets-register | super | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0292 | assets-register | super | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0293 | assets-register | super | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0294 | assets-register | super | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0295 | assets-register | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C0296 | assets-register | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C0297 | assets-register | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0298 | assets-register | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C0299 | assets-register | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0300 | assets-register | super | button[button] "By person" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0301 | assets-register | super | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0302 | assets-register | super | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0303 | assets-register | super | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0304 | assets-register | super | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0305 | assets-register | super | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0306 | assets-register | super | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0307 | assets-register | super | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0308 | assets-register | super | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0309 | assets-register | super | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0310 | assets-register | super | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0311 | assets-register | super | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0312 | assets-register | super | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0313 | assets-register | super | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0314 | assets-register | super | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0315 | assets-register | super | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0316 | assets-register | super | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0317 | assets-register | super | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0318 | assets-register | super | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0319 | assets-register | super | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0320 | assets-register | super | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0321 | assets-register | super | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0322 | assets-register | super | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0323 | assets-register | super | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0324 | assets-register | super | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0325 | assets-register | super | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0326 | assets-register | super | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0327 | assets-register | super | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0328 | assets-register | super | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0329 | assets-register | super | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0330 | assets-register | super | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0331 | assets-register | super | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0332 | assets-register | super | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0333 | assets-register | super | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0334 | assets-register | super | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0335 | assets-register | super | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0336 | assets-register | super | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0337 | assets-register | super | button[button] "Story MON-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0338 | assets-register | super | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0339 | assets-register | super | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0340 | assets-register | super | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0341 | assets-register | super | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0342 | assets-register | super | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0343 | assets-register | super | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0344 | assets-register | super | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0345 | assets-register | super | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0346 | assets-register | super | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0347 | assets-register | super | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0348 | assets-register | super | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0349 | assets-register | super | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0350 | assets-register | super | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0351 | assets-register | super | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0352 | assets-register | super | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0353 | assets-register | super | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0354 | assets-register | super | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0355 | assets-register | super | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0356 | assets-register | super | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0357 | assets-register | super | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0358 | assets-register | super | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0359 | assets-register | super | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0360 | assets-register | super | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0361 | assets-register | super | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0362 | assets-register | super | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0363 | assets-register | super | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0364 | assets-register | super | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0365 | assets-register | super | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0366 | assets-register | super | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0367 | assets-register | super | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0368 | assets-register | super | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0369 | assets-register | super | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0370 | assets-register | super | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0371 | assets-register | super | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0372 | assets-register | super | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0373 | assets-register | super | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0374 | assets-register | super | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0375 | assets-register | super | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0376 | assets-register | super | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0377 | assets-register | super | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0378 | assets-register | super | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0379 | assets-register | super | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0380 | assets-register | super | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0381 | assets-register | super | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0382 | assets-register | super | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0383 | assets-register | super | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0384 | assets-register | super | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0385 | assets-register | super | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0386 | assets-register | super | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0387 | assets-register | super | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0388 | assets-register | super | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0389 | assets-register | super | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0390 | assets-register | super | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0391 | assets-register | super | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0392 | assets-register | super | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0393 | assets-register | super | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0394 | assets-register | super | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0395 | assets-register | super | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0396 | assets-register | super | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0397 | assets-register | super | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0398 | assets-register | super | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0399 | assets-register | super | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0400 | assets-register | super | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0401 | assets-register | super | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0402 | assets-register | super | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0403 | assets-register | super | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0404 | assets-register | super | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0405 | assets-register | super | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0406 | assets-register | super | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0407 | assets-register | super | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0408 | assets-register | super | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0409 | assets-register | super | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0410 | assets-register | super | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0411 | assets-register | super | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0412 | assets-register | super | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0413 | assets-register | super | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0414 | assets-register | super | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0415 | assets-register | super | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0416 | assets-register | super | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0417 | assets-register | super | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0418 | assets-register | super | button[button] "Story L-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0419 | assets-register | super | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0420 | assets-register | super | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0421 | assets-register | super | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0422 | assets-register | super | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0423 | assets-register | super | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0424 | assets-register | super | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0425 | assets-register | super | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0426 | assets-register | super | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0427 | assets-register | super | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0428 | assets-register | super | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0429 | assets-register | super | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0430 | assets-register | super | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0431 | assets-register | super | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0432 | assets-register | super | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0433 | assets-register | super | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0434 | assets-register | super | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0435 | assets-register | super | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0436 | assets-requests | super | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1050 ms → /analytics/hr/assets#requests | WORKS |
| C0437 | assets-requests | super | (page) console errors | none | first run: 503 on signature images (synthetic seed stored cloud-style file keys the local store cannot read). Seed fixed; re-checked: none | WORKS |
| C0438 | assets-requests | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | first run: 503 on signature images (synthetic seed stored cloud-style file keys the local store cannot read). Seed fixed; re-checked: none | WORKS |
| C0439 | assets-requests | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0440 | assets-requests | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0441 | assets-requests | super | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C0442 | assets-requests | super | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0443 | assets-requests | super | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0444 | assets-requests | super | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0445 | assets-requests | super | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0446 | assets-requests | super | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0447 | assets-requests | super | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0448 | assets-requests | super | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0449 | assets-requests | super | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0450 | assets-requests | super | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0451 | assets-requests | super | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0452 | assets-requests | super | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0453 | assets-requests | super | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C0454 | assets-requests | super | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0455 | assets-requests | super | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0456 | assets-requests | super | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0457 | assets-requests | super | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0458 | assets-requests | super | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0459 | assets-requests | super | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0460 | assets-requests | super | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0461 | assets-requests | super | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0462 | assets-requests | super | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0463 | assets-requests | super | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C0464 | assets-requests | super | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0465 | assets-requests | super | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C0466 | assets-requests | super | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0467 | assets-requests | super | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C0468 | assets-requests | super | button[button] "Approve TKT-020" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0469 | assets-requests | super | button[button] "Reject TKT-020" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0470 | assets-requests | super | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C0471 | assets-requests | super | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0472 | assets-requests | super | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0473 | assets-requests | super | button[button] "Approve TKT-015" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0474 | assets-requests | super | button[button] "Reject TKT-015" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0475 | assets-requests | super | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0476 | assets-requests | super | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0477 | assets-requests | super | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0478 | assets-requests | super | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0479 | assets-requests | super | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0480 | assets-requests | super | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0481 | assets-requests | super | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0482 | assets-requests | super | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0483 | assets-requests | super | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0484 | assets-requests | super | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0485 | assets-requests | super | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0486 | assets-requests | super | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C0487 | assets-requests | super | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0488 | assets-requests | super | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0489 | assets-requests | super | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0490 | assets-requests | super | a "Form AF-20261201-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c187ec7d4c6bc22356c5757ca | WORKS |
| C0491 | assets-requests | super | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0492 | assets-requests | super | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0493 | assets-requests | super | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0494 | assets-requests | super | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0495 | assets-requests | super | a "Form AF-20261129-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c83e5f2b68a852078e913fa10 | WORKS |
| C0496 | assets-requests | super | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0497 | assets-requests | super | a "Form AF-20261128-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c0affa91cacf7551a9d907317 | WORKS |
| C0498 | assets-requests | super | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0499 | assets-requests | super | a "Form AF-20261126-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C0500 | assets-requests | super | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0501 | assets-requests | super | a "Form AF-20261126-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c2ec340f116a561bb96126c77 | WORKS |
| C0502 | assets-requests | super | button[button] "Approve TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0503 | assets-requests | super | button[button] "Reject TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0504 | assets-requests | super | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C0505 | assets-requests | super | button[button] "Approve TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0506 | assets-requests | super | button[button] "Reject TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0507 | assets-requests | super | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C0508 | assets-requests | super | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C0509 | assets-requests | super | a "Form AF-20261202-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cd0a3fc299c76180ce2f7f916 | WORKS |
| C0510 | assets-requests | super | a "Form AF-20261128-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c50815a361a668d57b7013694 | WORKS |
| C0511 | assets-requests | super | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C0512 | assets-requests | super | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C0513 | assets-requests | super | a "Form AF-20261105-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce1fc3a5b0758f1a3a917c000 | WORKS |
| C0514 | assets-requests | super | a "Form AF-20261031-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cfa3a9a1a2bcfced91091e98f | WORKS |
| C0515 | assets-requests | super | a "Form AF-20261026-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c348d9f06a191499ed766d72d | WORKS |
| C0516 | assets-requests | super | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C0517 | assets-requests | super | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C0518 | assets-requests | super | a "AF-20261202-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cd0a3fc299c76180ce2f7f916 | WORKS |
| C0519 | assets-requests | super | a "AF-20261201-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c187ec7d4c6bc22356c5757ca | WORKS |
| C0520 | assets-requests | super | a "AF-20261129-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c83e5f2b68a852078e913fa10 | WORKS |
| C0521 | assets-requests | super | a "AF-20261128-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c50815a361a668d57b7013694 | WORKS |
| C0522 | assets-requests | super | a "AF-20261128-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c0affa91cacf7551a9d907317 | WORKS |
| C0523 | assets-requests | super | a "AF-20261126-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c2ec340f116a561bb96126c77 | WORKS |
| C0524 | assets-requests | super | a "AF-20261126-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C0525 | assets-requests | super | a "AF-20261124-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c28d4bf4ea477267c38d55c10 | WORKS |
| C0526 | my-assets | super | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 917 ms → /my-assets | WORKS |
| C0527 | my-assets | super | (page) console errors | none | none | WORKS |
| C0528 | my-assets | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0529 | my-assets | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0530 | my-assets | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0531 | my-assets | super | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C0532 | my-assets | super | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0533 | my-assets | super | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0534 | my-assets | super | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C0535 | my-assets | super | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0536 | my-assets | super | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0537 | my-assets | super | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0538 | my-assets | super | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0539 | my-assets | super | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0540 | my-assets | super | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0541 | my-assets | super | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0542 | my-assets | super | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0543 | my-assets | super | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0544 | my-assets | super | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C0545 | my-assets | super | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C0546 | my-assets-waiting | super | (page) load | Block 7 item 8 (manager step); < 3 s | 914 ms → /my-assets?tab=waiting | WORKS |
| C0547 | my-assets-waiting | super | (page) console errors | none | none | WORKS |
| C0548 | my-assets-waiting | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0549 | my-assets-waiting | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0550 | my-assets-waiting | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0551 | my-assets-waiting | super | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C0552 | my-assets-waiting | super | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0553 | my-assets-waiting | super | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0554 | my-assets-waiting | super | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C0555 | my-assets-waiting | super | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0556 | my-assets-waiting | super | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0557 | my-assets-waiting | super | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0558 | my-assets-waiting | super | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0559 | my-assets-waiting | super | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C0560 | asset-forms | super | (page) load | owner list 8 Dec (#287 regression); < 3 s | 898 ms → /asset-forms | WORKS |
| C0561 | asset-forms | super | (page) console errors | none | none | WORKS |
| C0562 | asset-forms | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0563 | asset-forms | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0564 | asset-forms | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0565 | asset-forms | super | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C0566 | asset-forms | super | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0567 | asset-forms | super | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0568 | asset-forms | super | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C0569 | asset-forms | super | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C0570 | asset-forms | super | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /analytics/hr/assets#requests | WORKS |
| C0571 | dashboard | super | (page) load | sidebar: owner Phase 2; < 3 s | 1116 ms → /dashboard | WORKS |
| C0572 | dashboard | super | (page) console errors | none | none | WORKS |
| C0573 | dashboard | super | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0574 | dashboard | super | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0575 | dashboard | super | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0576 | dashboard | super | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0577 | dashboard | super | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0578 | dashboard | super | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0579 | dashboard | super | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0580 | dashboard | super | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0581 | dashboard | super | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0582 | dashboard | super | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0583 | dashboard | super | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0584 | dashboard | super | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0585 | dashboard | super | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0586 | dashboard | super | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0587 | dashboard | super | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0588 | dashboard | super | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0589 | dashboard | super | button[button] "14 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0590 | dashboard | super | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0591 | dashboard | super | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0592 | dashboard | super | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0593 | dashboard | super | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0594 | dashboard | super | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0595 | dashboard | super | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C0596 | dashboard | super | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0597 | dashboard | super | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0598 | dashboard | super | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0599 | dashboard | super | button[button] "Open leave analysis for Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0600 | dashboard | super | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0601 | dashboard | super | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0602 | dashboard | super | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0603 | dashboard | super | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0604 | dashboard | super | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0605 | dashboard | super | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0606 | dashboard | super | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0607 | dashboard | super | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0608 | dashboard | super | button[button] "2026-12-01: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0609 | dashboard | super | button[button] "2026-12-02: no attendance result · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0610 | dashboard | super | button[button] "2026-12-03: no attendance result · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0611 | dashboard | super | button[button] "2026-12-04: no attendance result · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0612 | dashboard | super | button[button] "2026-12-05: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0613 | dashboard | super | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0614 | dashboard | super | button[button] "2026-12-07: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0615 | dashboard | super | button[button] "2026-12-08: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0616 | dashboard | super | button[button] "2026-12-09: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0617 | dashboard | super | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0618 | dashboard | super | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0619 | dashboard | super | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0620 | dashboard | super | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0621 | dashboard | super | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0622 | dashboard | super | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0623 | dashboard | super | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0624 | dashboard | super | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0625 | dashboard | super | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0626 | dashboard | super | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0627 | dashboard | super | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0628 | dashboard | super | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0629 | dashboard | super | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0630 | dashboard | super | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0631 | dashboard | super | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0632 | dashboard | super | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0633 | dashboard | super | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0634 | dashboard | super | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0635 | dashboard | super | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0636 | dashboard | super | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0637 | dashboard | super | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0638 | dashboard | super | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0639 | dashboard | super | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0640 | dashboard | super | button[button] "Total present days: 0. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0641 | dashboard | super | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0642 | dashboard | super | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0643 | dashboard | super | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0644 | dashboard | super | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0645 | dashboard | super | button[button] "SE Sam Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0646 | dashboard | super | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0647 | dashboard | super | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0648 | dashboard | super | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0649 | dashboard | super | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0650 | dashboard | super | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0651 | dashboard | super | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0652 | dashboard | super | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0653 | dashboard | super | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0654 | dashboard | super | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0655 | dashboard | super | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0656 | dashboard | super | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0657 | dashboard | super | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0658 | dashboard | super | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0659 | dashboard | super | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0660 | dashboard | super | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0661 | dashboard | super | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0662 | dashboard | super | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0663 | dashboard | super | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0664 | dashboard | super | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0665 | dashboard | super | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0666 | dashboard | super | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0667 | dashboard | super | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0668 | dashboard | super | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0669 | dashboard | super | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0670 | dashboard | super | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0671 | dashboard | super | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0672 | dashboard | super | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0673 | dashboard | super | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0674 | dashboard | super | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0675 | dashboard | super | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0676 | dashboard | super | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0677 | dashboard | super | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0678 | dashboard | super | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0679 | dashboard | super | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0680 | dashboard | super | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0681 | dashboard | super | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0682 | dashboard | super | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0683 | dashboard | super | button[button] "Tue 1 Dec 9:45 AM – 6:43 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0684 | dashboard | super | button[button] "Wed 2 Dec 11:07 AM – 8:41 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0685 | dashboard | super | button[button] "Thu 3 Dec 10:01 AM – 7:35 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0686 | dashboard | super | button[button] "Fri 4 Dec 10:08 AM – 7:13 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0687 | dashboard | super | button[button] "Sat 5 Dec 9:45 AM – 6:56 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0688 | dashboard | super | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0689 | dashboard | super | button[button] "Mon 7 Dec 9:59 AM – 7:21 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0690 | dashboard | super | button[button] "Tue 8 Dec 10:01 AM – 11:22 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0691 | dashboard | super | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0692 | dashboard | super | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0693 | dashboard | super | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0694 | dashboard | super | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0695 | dashboard | super | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0696 | dashboard | super | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0697 | dashboard | super | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C0698 | people | admin | (page) load | 00-design-inventory §People; < 3 s | 913 ms → /analytics/hr/people | WORKS |
| C0699 | people | admin | (page) console errors | none | none | WORKS |
| C0700 | people | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0701 | people | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0702 | people | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0703 | people | admin | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C0704 | people | admin | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C0705 | people | admin | button[button] "Department filter" | 00-design-inventory §People | updates the page | WORKS |
| C0706 | people | admin | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C0707 | people | admin | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C0708 | people | admin | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C0709 | people | admin | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C0710 | people | admin | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C0711 | people | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C0712 | people | admin | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C0713 | people | admin | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C0714 | people | admin | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0715 | people | admin | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C0716 | people | admin | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C0717 | people | admin | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C0718 | people | admin | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C0719 | people | admin | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C0720 | people | admin | button[button] "Birthdays 6" | 00-design-inventory §People | updates the page | WORKS |
| C0721 | people | admin | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C0722 | people | admin | button[button] "Show all 14 events" | 00-design-inventory §People | updates the page | WORKS |
| C0723 | people | admin | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | updates the page | WORKS |
| C0724 | people | admin | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C0725 | people | admin | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C0726 | att-analytics | admin | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1102 ms → /analytics/hr/attendance#analytics | WORKS |
| C0727 | att-analytics | admin | (page) console errors | none | none | WORKS |
| C0728 | att-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0729 | att-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0730 | att-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0731 | att-analytics | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C0732 | att-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0733 | att-analytics | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0734 | att-analytics | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0735 | att-analytics | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0736 | att-analytics | admin | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C0737 | att-analytics | admin | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C0738 | att-analytics | admin | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C0739 | att-analytics | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C0740 | att-analytics | admin | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0741 | att-analytics | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0742 | att-analytics | admin | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C0743 | att-analytics | admin | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0744 | att-analytics | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C0745 | att-analytics | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C0746 | att-analytics | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0747 | att-analytics | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0748 | att-daily | admin | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1093 ms → /analytics/hr/attendance#daily | WORKS |
| C0749 | att-daily | admin | (page) console errors | none | none | WORKS |
| C0750 | att-daily | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0751 | att-daily | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0752 | att-daily | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0753 | att-daily | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C0754 | att-daily | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0755 | att-daily | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0756 | att-daily | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0757 | att-daily | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0758 | att-daily | admin | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C0759 | att-daily | admin | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C0760 | att-daily | admin | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C0761 | att-daily | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C0762 | att-daily | admin | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0763 | att-daily | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0764 | att-daily | admin | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C0765 | att-daily | admin | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0766 | att-daily | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0767 | att-daily | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0768 | att-daily | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0769 | att-daily | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0770 | att-daily | admin | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C0771 | att-daily | admin | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0772 | att-daily | admin | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0773 | att-daily | admin | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C0774 | att-daily | admin | button[button] "No record yet 10" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0775 | att-daily | admin | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C0776 | att-daily | admin | button[button] "Expected 29 0 off today" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0777 | att-daily | admin | button[button] "Present 29 −1 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0778 | att-daily | admin | button[button] "Came late 0 −4 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0779 | att-daily | admin | button[button] "On leave 0 −3 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0780 | att-daily | admin | button[button] "No-show 0 0 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0781 | att-daily | admin | button[button] "Missing punch-out 0 —" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C0782 | att-daily | admin | button[button] "Open Aditya Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0783 | att-daily | admin | button[button] "Open Alex Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0784 | att-daily | admin | button[button] "Open Anika Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0785 | att-daily | admin | button[button] "Open Arjun Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0786 | att-daily | admin | button[button] "Open Bhavna Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0787 | att-daily | admin | button[button] "Open Diya Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0788 | att-daily | admin | button[button] "Open Farhan Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0789 | att-daily | admin | button[button] "Open Hari Stub's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0790 | att-daily | admin | button[button] "Open Harper Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0791 | att-daily | admin | button[button] "Open Indra Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0792 | att-daily | admin | button[button] "Open Ishaan Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0793 | att-daily | admin | button[button] "Open Kavya Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0794 | att-daily | admin | button[button] "Open Kiran Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0795 | att-daily | admin | button[button] "Open Leela Stub's day" | 00-design-inventory §Attendance view 2 | loads data (4 calls) | WORKS |
| C0796 | att-daily | admin | button[button] "Open Manav Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0797 | att-daily | admin | button[button] "Open Meera Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0798 | att-daily | admin | button[button] "Open Morgan Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0799 | att-daily | admin | button[button] "Open Neel Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0800 | att-daily | admin | button[button] "Open Pranav Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0801 | att-daily | admin | button[button] "Open Ritu Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0802 | att-daily | admin | button[button] "Open Sahil Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0803 | att-daily | admin | button[button] "Open Sam Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0804 | att-daily | admin | button[button] "Open Tanvi Stub's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0805 | att-daily | admin | button[button] "Open Tara Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0806 | att-daily | admin | button[button] "Open Uday Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0807 | att-daily | admin | button[button] "Open Varun Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0808 | att-daily | admin | button[button] "Open Vikram Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0809 | att-daily | admin | button[button] "Open Yash Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C0810 | att-daily | admin | button[button] "Open Zoya Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (5 calls) | WORKS |
| C0811 | att-requests | admin | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1070 ms → /analytics/hr/attendance#requests | WORKS |
| C0812 | att-requests | admin | (page) console errors | none | none | WORKS |
| C0813 | att-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0814 | att-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0815 | att-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0816 | att-requests | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C0817 | att-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0818 | att-requests | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0819 | att-requests | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0820 | att-requests | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0821 | att-requests | admin | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C0822 | att-requests | admin | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C0823 | att-requests | admin | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C0824 | att-requests | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0825 | att-requests | admin | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0826 | att-requests | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0827 | att-requests | admin | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C0828 | att-requests | admin | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0829 | att-requests | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0830 | att-requests | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C0831 | att-requests | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0832 | att-requests | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C0833 | att-requests | admin | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0834 | att-requests | admin | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0835 | att-requests | admin | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0836 | att-requests | admin | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0837 | att-requests | admin | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0838 | att-requests | admin | button[button] "Pending" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0839 | att-requests | admin | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0840 | att-requests | admin | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0841 | att-requests | admin | button[button] "All types" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C0842 | att-requests | admin | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0843 | att-requests | admin | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C0844 | att-requests | admin | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (3 calls) | WORKS |
| C0845 | att-requests | admin | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0846 | att-requests | admin | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0847 | att-requests | admin | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C0848 | att-monthly | admin | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1117 ms → /analytics/hr/attendance#monthly | WORKS |
| C0849 | att-monthly | admin | (page) console errors | none | none | WORKS |
| C0850 | att-monthly | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0851 | att-monthly | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0852 | att-monthly | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0853 | att-monthly | admin | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C0854 | att-monthly | admin | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0855 | att-monthly | admin | button[button] "Department filter" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0856 | att-monthly | admin | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0857 | att-monthly | admin | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0858 | att-monthly | admin | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C0859 | att-monthly | admin | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C0860 | att-monthly | admin | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C0861 | att-monthly | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0862 | att-monthly | admin | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0863 | att-monthly | admin | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0864 | att-monthly | admin | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C0865 | att-monthly | admin | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0866 | att-monthly | admin | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C0867 | att-monthly | admin | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C0868 | att-monthly | admin | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C0869 | att-monthly | admin | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0870 | att-monthly | admin | button[button] "Summary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0871 | att-monthly | admin | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C0872 | att-monthly | admin | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0873 | att-monthly | admin | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0874 | att-monthly | admin | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C0875 | att-monthly | admin | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C0876 | att-monthly | admin | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0877 | att-monthly | admin | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0878 | att-monthly | admin | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0879 | att-monthly | admin | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0880 | att-monthly | admin | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0881 | att-monthly | admin | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0882 | att-monthly | admin | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0883 | att-monthly | admin | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0884 | att-monthly | admin | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0885 | att-monthly | admin | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0886 | att-monthly | admin | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0887 | att-monthly | admin | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0888 | att-monthly | admin | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0889 | att-monthly | admin | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0890 | att-monthly | admin | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0891 | att-monthly | admin | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0892 | att-monthly | admin | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0893 | att-monthly | admin | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0894 | att-monthly | admin | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0895 | att-monthly | admin | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0896 | att-monthly | admin | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0897 | att-monthly | admin | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0898 | att-monthly | admin | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0899 | att-monthly | admin | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0900 | att-monthly | admin | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0901 | att-monthly | admin | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0902 | att-monthly | admin | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0903 | att-monthly | admin | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0904 | att-monthly | admin | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0905 | att-monthly | admin | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0906 | att-monthly | admin | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0907 | att-monthly | admin | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0908 | att-monthly | admin | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0909 | att-monthly | admin | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0910 | att-monthly | admin | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0911 | att-monthly | admin | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0912 | att-monthly | admin | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0913 | att-monthly | admin | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0914 | att-monthly | admin | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0915 | att-monthly | admin | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0916 | att-monthly | admin | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C0917 | assets-analytics | admin | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1056 ms → /analytics/hr/assets#analytics | WORKS |
| C0918 | assets-analytics | admin | (page) console errors | none | none | WORKS |
| C0919 | assets-analytics | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0920 | assets-analytics | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0921 | assets-analytics | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0922 | assets-analytics | admin | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C0923 | assets-analytics | admin | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0924 | assets-analytics | admin | button[button] "Department filter" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0925 | assets-analytics | admin | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0926 | assets-analytics | admin | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0927 | assets-analytics | admin | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C0928 | assets-analytics | admin | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C0929 | assets-analytics | admin | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C0930 | assets-analytics | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0931 | assets-analytics | admin | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0932 | assets-analytics | admin | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0933 | assets-analytics | admin | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0934 | assets-analytics | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C0935 | assets-analytics | admin | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0936 | assets-analytics | admin | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0937 | assets-analytics | admin | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0938 | assets-analytics | admin | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0939 | assets-analytics | admin | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0940 | assets-analytics | admin | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0941 | assets-analytics | admin | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0942 | assets-analytics | admin | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0943 | assets-analytics | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0944 | assets-analytics | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0945 | assets-analytics | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0946 | assets-analytics | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C0947 | assets-analytics | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0948 | assets-analytics | admin | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0949 | assets-analytics | admin | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C0950 | assets-analytics | admin | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0951 | assets-analytics | admin | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0952 | assets-analytics | admin | button[button] "Laptop" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0953 | assets-analytics | admin | button[button] "Monitor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0954 | assets-analytics | admin | button[button] "Keyboard" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0955 | assets-analytics | admin | button[button] "Mouse" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0956 | assets-analytics | admin | button[button] "Mobile phone" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0957 | assets-analytics | admin | button[button] "SIM card" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0958 | assets-analytics | admin | button[button] "Headset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0959 | assets-analytics | admin | button[button] "Docking station" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0960 | assets-analytics | admin | button[button] "Office chair" | 00-design-inventory §Assets; owner list 8 Dec | click blocked: type buttons wrapped under the chart. Fix: #314 (auto-merge on) | BROKEN |
| C0961 | assets-analytics | admin | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0962 | assets-analytics | admin | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0963 | assets-analytics | admin | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0964 | assets-analytics | admin | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C0965 | assets-analytics | admin | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C0966 | assets-register | admin | (page) load | 00-design-inventory §Assets register; < 3 s | 1008 ms → /analytics/hr/assets#register | WORKS |
| C0967 | assets-register | admin | (page) console errors | none | none | WORKS |
| C0968 | assets-register | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C0969 | assets-register | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C0970 | assets-register | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C0971 | assets-register | admin | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C0972 | assets-register | admin | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0973 | assets-register | admin | button[button] "Department filter" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0974 | assets-register | admin | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0975 | assets-register | admin | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0976 | assets-register | admin | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C0977 | assets-register | admin | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C0978 | assets-register | admin | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C0979 | assets-register | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0980 | assets-register | admin | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0981 | assets-register | admin | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0982 | assets-register | admin | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0983 | assets-register | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C0984 | assets-register | admin | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0985 | assets-register | admin | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0986 | assets-register | admin | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0987 | assets-register | admin | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0988 | assets-register | admin | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0989 | assets-register | admin | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0990 | assets-register | admin | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0991 | assets-register | admin | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0992 | assets-register | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C0993 | assets-register | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C0994 | assets-register | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0995 | assets-register | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C0996 | assets-register | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C0997 | assets-register | admin | button[button] "By person" | 00-design-inventory §Assets register | updates the page | WORKS |
| C0998 | assets-register | admin | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C0999 | assets-register | admin | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1000 | assets-register | admin | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1001 | assets-register | admin | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1002 | assets-register | admin | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1003 | assets-register | admin | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1004 | assets-register | admin | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1005 | assets-register | admin | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1006 | assets-register | admin | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1007 | assets-register | admin | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1008 | assets-register | admin | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1009 | assets-register | admin | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1010 | assets-register | admin | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1011 | assets-register | admin | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1012 | assets-register | admin | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1013 | assets-register | admin | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1014 | assets-register | admin | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1015 | assets-register | admin | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1016 | assets-register | admin | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1017 | assets-register | admin | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1018 | assets-register | admin | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1019 | assets-register | admin | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1020 | assets-register | admin | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1021 | assets-register | admin | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1022 | assets-register | admin | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1023 | assets-register | admin | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1024 | assets-register | admin | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1025 | assets-register | admin | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1026 | assets-register | admin | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1027 | assets-register | admin | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1028 | assets-register | admin | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1029 | assets-register | admin | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1030 | assets-register | admin | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1031 | assets-register | admin | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1032 | assets-register | admin | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1033 | assets-register | admin | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1034 | assets-register | admin | button[button] "Story MON-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1035 | assets-register | admin | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1036 | assets-register | admin | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1037 | assets-register | admin | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1038 | assets-register | admin | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1039 | assets-register | admin | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1040 | assets-register | admin | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1041 | assets-register | admin | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1042 | assets-register | admin | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1043 | assets-register | admin | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1044 | assets-register | admin | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1045 | assets-register | admin | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1046 | assets-register | admin | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1047 | assets-register | admin | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1048 | assets-register | admin | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1049 | assets-register | admin | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1050 | assets-register | admin | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1051 | assets-register | admin | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1052 | assets-register | admin | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1053 | assets-register | admin | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1054 | assets-register | admin | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1055 | assets-register | admin | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1056 | assets-register | admin | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1057 | assets-register | admin | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1058 | assets-register | admin | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1059 | assets-register | admin | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1060 | assets-register | admin | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1061 | assets-register | admin | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1062 | assets-register | admin | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1063 | assets-register | admin | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1064 | assets-register | admin | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1065 | assets-register | admin | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1066 | assets-register | admin | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1067 | assets-register | admin | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1068 | assets-register | admin | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1069 | assets-register | admin | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1070 | assets-register | admin | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1071 | assets-register | admin | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1072 | assets-register | admin | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1073 | assets-register | admin | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1074 | assets-register | admin | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1075 | assets-register | admin | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1076 | assets-register | admin | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1077 | assets-register | admin | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1078 | assets-register | admin | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1079 | assets-register | admin | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1080 | assets-register | admin | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1081 | assets-register | admin | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1082 | assets-register | admin | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1083 | assets-register | admin | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1084 | assets-register | admin | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1085 | assets-register | admin | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1086 | assets-register | admin | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1087 | assets-register | admin | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1088 | assets-register | admin | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1089 | assets-register | admin | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1090 | assets-register | admin | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1091 | assets-register | admin | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1092 | assets-register | admin | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1093 | assets-register | admin | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1094 | assets-register | admin | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1095 | assets-register | admin | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1096 | assets-register | admin | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1097 | assets-register | admin | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1098 | assets-register | admin | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1099 | assets-register | admin | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1100 | assets-register | admin | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1101 | assets-register | admin | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1102 | assets-register | admin | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1103 | assets-register | admin | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1104 | assets-register | admin | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1105 | assets-register | admin | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1106 | assets-register | admin | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1107 | assets-register | admin | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1108 | assets-register | admin | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1109 | assets-register | admin | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1110 | assets-register | admin | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1111 | assets-register | admin | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1112 | assets-register | admin | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1113 | assets-register | admin | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1114 | assets-register | admin | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1115 | assets-register | admin | button[button] "Story L-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1116 | assets-register | admin | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1117 | assets-register | admin | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1118 | assets-register | admin | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1119 | assets-register | admin | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1120 | assets-register | admin | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1121 | assets-register | admin | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1122 | assets-register | admin | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1123 | assets-register | admin | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1124 | assets-register | admin | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1125 | assets-register | admin | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1126 | assets-register | admin | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1127 | assets-register | admin | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1128 | assets-register | admin | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1129 | assets-register | admin | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1130 | assets-register | admin | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1131 | assets-register | admin | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1132 | assets-register | admin | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1133 | assets-requests | admin | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1019 ms → /analytics/hr/assets#requests | WORKS |
| C1134 | assets-requests | admin | (page) console errors | none | first run: 503 on signature images (synthetic seed stored cloud-style file keys the local store cannot read). Seed fixed; re-checked: none | WORKS |
| C1135 | assets-requests | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | first run: 503 on signature images (synthetic seed stored cloud-style file keys the local store cannot read). Seed fixed; re-checked: none | WORKS |
| C1136 | assets-requests | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1137 | assets-requests | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1138 | assets-requests | admin | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1139 | assets-requests | admin | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1140 | assets-requests | admin | button[button] "Department filter" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1141 | assets-requests | admin | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1142 | assets-requests | admin | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1143 | assets-requests | admin | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1144 | assets-requests | admin | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1145 | assets-requests | admin | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1146 | assets-requests | admin | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1147 | assets-requests | admin | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1148 | assets-requests | admin | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1149 | assets-requests | admin | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1150 | assets-requests | admin | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C1151 | assets-requests | admin | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1152 | assets-requests | admin | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1153 | assets-requests | admin | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1154 | assets-requests | admin | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1155 | assets-requests | admin | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1156 | assets-requests | admin | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1157 | assets-requests | admin | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1158 | assets-requests | admin | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1159 | assets-requests | admin | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1160 | assets-requests | admin | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C1161 | assets-requests | admin | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1162 | assets-requests | admin | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1163 | assets-requests | admin | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1164 | assets-requests | admin | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C1165 | assets-requests | admin | button[button] "Approve TKT-020" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1166 | assets-requests | admin | button[button] "Reject TKT-020" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1167 | assets-requests | admin | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C1168 | assets-requests | admin | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1169 | assets-requests | admin | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1170 | assets-requests | admin | button[button] "Approve TKT-015" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1171 | assets-requests | admin | button[button] "Reject TKT-015" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1172 | assets-requests | admin | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1173 | assets-requests | admin | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1174 | assets-requests | admin | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1175 | assets-requests | admin | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1176 | assets-requests | admin | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1177 | assets-requests | admin | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1178 | assets-requests | admin | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1179 | assets-requests | admin | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1180 | assets-requests | admin | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1181 | assets-requests | admin | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1182 | assets-requests | admin | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1183 | assets-requests | admin | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C1184 | assets-requests | admin | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1185 | assets-requests | admin | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1186 | assets-requests | admin | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1187 | assets-requests | admin | a "Form AF-20261201-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c187ec7d4c6bc22356c5757ca | WORKS |
| C1188 | assets-requests | admin | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1189 | assets-requests | admin | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1190 | assets-requests | admin | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1191 | assets-requests | admin | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1192 | assets-requests | admin | a "Form AF-20261129-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c83e5f2b68a852078e913fa10 | WORKS |
| C1193 | assets-requests | admin | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1194 | assets-requests | admin | a "Form AF-20261128-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c0affa91cacf7551a9d907317 | WORKS |
| C1195 | assets-requests | admin | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1196 | assets-requests | admin | a "Form AF-20261126-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C1197 | assets-requests | admin | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1198 | assets-requests | admin | a "Form AF-20261126-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c2ec340f116a561bb96126c77 | WORKS |
| C1199 | assets-requests | admin | button[button] "Approve TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1200 | assets-requests | admin | button[button] "Reject TKT-002 on behalf of Morgan Demo" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1201 | assets-requests | admin | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C1202 | assets-requests | admin | button[button] "Approve TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1203 | assets-requests | admin | button[button] "Reject TKT-003 on behalf of Vikram Sample" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1204 | assets-requests | admin | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C1205 | assets-requests | admin | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C1206 | assets-requests | admin | a "Form AF-20261202-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cd0a3fc299c76180ce2f7f916 | WORKS |
| C1207 | assets-requests | admin | a "Form AF-20261128-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c50815a361a668d57b7013694 | WORKS |
| C1208 | assets-requests | admin | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C1209 | assets-requests | admin | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C1210 | assets-requests | admin | a "Form AF-20261105-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce1fc3a5b0758f1a3a917c000 | WORKS |
| C1211 | assets-requests | admin | a "Form AF-20261031-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cfa3a9a1a2bcfced91091e98f | WORKS |
| C1212 | assets-requests | admin | a "Form AF-20261026-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c348d9f06a191499ed766d72d | WORKS |
| C1213 | assets-requests | admin | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C1214 | assets-requests | admin | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1215 | assets-requests | admin | a "AF-20261202-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cd0a3fc299c76180ce2f7f916 | WORKS |
| C1216 | assets-requests | admin | a "AF-20261201-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c187ec7d4c6bc22356c5757ca | WORKS |
| C1217 | assets-requests | admin | a "AF-20261129-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c83e5f2b68a852078e913fa10 | WORKS |
| C1218 | assets-requests | admin | a "AF-20261128-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c50815a361a668d57b7013694 | WORKS |
| C1219 | assets-requests | admin | a "AF-20261128-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c0affa91cacf7551a9d907317 | WORKS |
| C1220 | assets-requests | admin | a "AF-20261126-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c2ec340f116a561bb96126c77 | WORKS |
| C1221 | assets-requests | admin | a "AF-20261126-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C1222 | assets-requests | admin | a "AF-20261124-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c28d4bf4ea477267c38d55c10 | WORKS |
| C1223 | my-assets | admin | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 932 ms → /my-assets | WORKS |
| C1224 | my-assets | admin | (page) console errors | none | none | WORKS |
| C1225 | my-assets | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1226 | my-assets | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1227 | my-assets | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1228 | my-assets | admin | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1229 | my-assets | admin | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1230 | my-assets | admin | button[button] "Department filter" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1231 | my-assets | admin | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1232 | my-assets | admin | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1233 | my-assets | admin | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1234 | my-assets | admin | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1235 | my-assets | admin | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1236 | my-assets | admin | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1237 | my-assets | admin | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1238 | my-assets | admin | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1239 | my-assets | admin | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1240 | my-assets | admin | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1241 | my-assets | admin | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1242 | my-assets | admin | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C1243 | my-assets-waiting | admin | (page) load | Block 7 item 8 (manager step); < 3 s | 932 ms → /my-assets?tab=waiting | WORKS |
| C1244 | my-assets-waiting | admin | (page) console errors | none | none | WORKS |
| C1245 | my-assets-waiting | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1246 | my-assets-waiting | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1247 | my-assets-waiting | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1248 | my-assets-waiting | admin | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1249 | my-assets-waiting | admin | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1250 | my-assets-waiting | admin | button[button] "Department filter" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1251 | my-assets-waiting | admin | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1252 | my-assets-waiting | admin | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1253 | my-assets-waiting | admin | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1254 | my-assets-waiting | admin | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1255 | my-assets-waiting | admin | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1256 | my-assets-waiting | admin | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1257 | asset-forms | admin | (page) load | owner list 8 Dec (#287 regression); < 3 s | 919 ms → /asset-forms | WORKS |
| C1258 | asset-forms | admin | (page) console errors | none | none | WORKS |
| C1259 | asset-forms | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1260 | asset-forms | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1261 | asset-forms | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1262 | asset-forms | admin | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1263 | asset-forms | admin | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1264 | asset-forms | admin | button[button] "Department filter" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1265 | asset-forms | admin | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1266 | asset-forms | admin | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1267 | asset-forms | admin | a "All asset forms (HR record)" | owner list 8 Dec (#287 regression) | goes to /analytics/hr/assets#requests | WORKS |
| C1268 | dashboard | admin | (page) load | sidebar: owner Phase 2; < 3 s | 1292 ms → /dashboard | WORKS |
| C1269 | dashboard | admin | (page) console errors | none | none | WORKS |
| C1270 | dashboard | admin | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1271 | dashboard | admin | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1272 | dashboard | admin | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1273 | dashboard | admin | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1274 | dashboard | admin | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1275 | dashboard | admin | button[button] "Department filter" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1276 | dashboard | admin | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1277 | dashboard | admin | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1278 | dashboard | admin | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1279 | dashboard | admin | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1280 | dashboard | admin | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1281 | dashboard | admin | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1282 | dashboard | admin | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1283 | dashboard | admin | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1284 | dashboard | admin | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1285 | dashboard | admin | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1286 | dashboard | admin | button[button] "14 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1287 | dashboard | admin | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1288 | dashboard | admin | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1289 | dashboard | admin | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1290 | dashboard | admin | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1291 | dashboard | admin | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1292 | dashboard | admin | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C1293 | dashboard | admin | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1294 | dashboard | admin | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1295 | dashboard | admin | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1296 | dashboard | admin | button[button] "Open leave analysis for Alex Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1297 | dashboard | admin | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1298 | dashboard | admin | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1299 | dashboard | admin | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1300 | dashboard | admin | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1301 | dashboard | admin | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1302 | dashboard | admin | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1303 | dashboard | admin | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1304 | dashboard | admin | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1305 | dashboard | admin | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1306 | dashboard | admin | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1307 | dashboard | admin | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1308 | dashboard | admin | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1309 | dashboard | admin | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1310 | dashboard | admin | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1311 | dashboard | admin | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1312 | dashboard | admin | button[button] "2026-12-08: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1313 | dashboard | admin | button[button] "2026-12-09: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1314 | dashboard | admin | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1315 | dashboard | admin | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1316 | dashboard | admin | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1317 | dashboard | admin | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1318 | dashboard | admin | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1319 | dashboard | admin | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1320 | dashboard | admin | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1321 | dashboard | admin | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1322 | dashboard | admin | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1323 | dashboard | admin | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1324 | dashboard | admin | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1325 | dashboard | admin | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1326 | dashboard | admin | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1327 | dashboard | admin | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1328 | dashboard | admin | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1329 | dashboard | admin | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1330 | dashboard | admin | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1331 | dashboard | admin | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1332 | dashboard | admin | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1333 | dashboard | admin | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1334 | dashboard | admin | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1335 | dashboard | admin | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1336 | dashboard | admin | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1337 | dashboard | admin | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1338 | dashboard | admin | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1339 | dashboard | admin | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1340 | dashboard | admin | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1341 | dashboard | admin | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1342 | dashboard | admin | button[button] "AE Alex Example ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1343 | dashboard | admin | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1344 | dashboard | admin | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1345 | dashboard | admin | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1346 | dashboard | admin | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1347 | dashboard | admin | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1348 | dashboard | admin | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1349 | dashboard | admin | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1350 | dashboard | admin | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1351 | dashboard | admin | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1352 | dashboard | admin | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1353 | dashboard | admin | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1354 | dashboard | admin | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1355 | dashboard | admin | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1356 | dashboard | admin | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1357 | dashboard | admin | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1358 | dashboard | admin | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1359 | dashboard | admin | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1360 | dashboard | admin | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1361 | dashboard | admin | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1362 | dashboard | admin | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1363 | dashboard | admin | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1364 | dashboard | admin | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1365 | dashboard | admin | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1366 | dashboard | admin | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1367 | dashboard | admin | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1368 | dashboard | admin | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1369 | dashboard | admin | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1370 | dashboard | admin | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1371 | dashboard | admin | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1372 | dashboard | admin | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1373 | dashboard | admin | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1374 | dashboard | admin | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1375 | dashboard | admin | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1376 | dashboard | admin | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1377 | dashboard | admin | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1378 | dashboard | admin | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1379 | dashboard | admin | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1380 | dashboard | admin | button[button] "Tue 1 Dec 9:38 AM – 7:36 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1381 | dashboard | admin | button[button] "Wed 2 Dec 9:41 AM – 6:42 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1382 | dashboard | admin | button[button] "Thu 3 Dec 9:29 AM – 6:59 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1383 | dashboard | admin | button[button] "Fri 4 Dec 9:15 AM – 6:33 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1384 | dashboard | admin | button[button] "Sat 5 Dec 10:06 AM – 7:15 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1385 | dashboard | admin | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1386 | dashboard | admin | button[button] "Mon 7 Dec 9:27 AM – 6:30 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1387 | dashboard | admin | button[button] "Tue 8 Dec 9:21 AM – 11:33 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1388 | dashboard | admin | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1389 | dashboard | admin | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1390 | dashboard | admin | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1391 | dashboard | admin | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1392 | dashboard | admin | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1393 | dashboard | admin | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1394 | dashboard | admin | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1395 | people | hr | (page) load | 00-design-inventory §People; < 3 s | 975 ms → /analytics/hr/people | WORKS |
| C1396 | people | hr | (page) console errors | none | none | WORKS |
| C1397 | people | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1398 | people | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1399 | people | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1400 | people | hr | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C1401 | people | hr | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C1402 | people | hr | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C1403 | people | hr | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C1404 | people | hr | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C1405 | people | hr | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C1406 | people | hr | a "Assets" | 00-design-inventory §People | goes to /analytics/hr/assets | WORKS |
| C1407 | people | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C1408 | people | hr | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C1409 | people | hr | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C1410 | people | hr | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1411 | people | hr | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C1412 | people | hr | button[button] "Last working days 2" | 00-design-inventory §People | updates the page | WORKS |
| C1413 | people | hr | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C1414 | people | hr | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C1415 | people | hr | button[button] "Joining 3" | 00-design-inventory §People | updates the page | WORKS |
| C1416 | people | hr | button[button] "Birthdays 6" | 00-design-inventory §People | updates the page | WORKS |
| C1417 | people | hr | button[button] "Work anniversaries 3" | 00-design-inventory §People | updates the page | WORKS |
| C1418 | people | hr | button[button] "Show all 14 events" | 00-design-inventory §People | updates the page | WORKS |
| C1419 | people | hr | button[button] "Joined, left or leaving 18" | 00-design-inventory §People | updates the page | WORKS |
| C1420 | people | hr | button[button] "Everyone 42" | 00-design-inventory §People | updates the page | WORKS |
| C1421 | people | hr | button[button] "Download the list as CSV" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C1422 | att-analytics | hr | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1049 ms → /analytics/hr/attendance#analytics | WORKS |
| C1423 | att-analytics | hr | (page) console errors | none | none | WORKS |
| C1424 | att-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1425 | att-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1426 | att-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1427 | att-analytics | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C1428 | att-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1429 | att-analytics | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1430 | att-analytics | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1431 | att-analytics | hr | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C1432 | att-analytics | hr | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C1433 | att-analytics | hr | a "Assets" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/assets | WORKS |
| C1434 | att-analytics | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C1435 | att-analytics | hr | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1436 | att-analytics | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1437 | att-analytics | hr | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C1438 | att-analytics | hr | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1439 | att-analytics | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C1440 | att-analytics | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C1441 | att-analytics | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1442 | att-analytics | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1443 | att-daily | hr | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1072 ms → /analytics/hr/attendance#daily | WORKS |
| C1444 | att-daily | hr | (page) console errors | none | none | WORKS |
| C1445 | att-daily | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1446 | att-daily | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1447 | att-daily | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1448 | att-daily | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C1449 | att-daily | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1450 | att-daily | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1451 | att-daily | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1452 | att-daily | hr | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C1453 | att-daily | hr | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C1454 | att-daily | hr | a "Assets" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/assets | WORKS |
| C1455 | att-daily | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C1456 | att-daily | hr | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1457 | att-daily | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1458 | att-daily | hr | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C1459 | att-daily | hr | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1460 | att-daily | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1461 | att-daily | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1462 | att-daily | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1463 | att-daily | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1464 | att-daily | hr | a "Imports" | 00-design-inventory §Attendance view 2 | goes to /attendance/import | WORKS |
| C1465 | att-daily | hr | button[button] "Download Excel" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1466 | att-daily | hr | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1467 | att-daily | hr | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C1468 | att-daily | hr | button[button] "No record yet 10" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1469 | att-daily | hr | button[button] "Corrections waiting 8" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C1470 | att-daily | hr | button[button] "Expected 29 0 off today" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1471 | att-daily | hr | button[button] "Present 29 −1 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1472 | att-daily | hr | button[button] "Came late 0 −4 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1473 | att-daily | hr | button[button] "On leave 0 −3 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1474 | att-daily | hr | button[button] "No-show 0 0 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1475 | att-daily | hr | button[button] "Missing punch-out 0 —" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C1476 | att-daily | hr | button[button] "Open Aditya Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1477 | att-daily | hr | button[button] "Open Alex Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1478 | att-daily | hr | button[button] "Open Anika Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1479 | att-daily | hr | button[button] "Open Arjun Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1480 | att-daily | hr | button[button] "Open Bhavna Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1481 | att-daily | hr | button[button] "Open Diya Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1482 | att-daily | hr | button[button] "Open Farhan Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1483 | att-daily | hr | button[button] "Open Hari Stub's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1484 | att-daily | hr | button[button] "Open Harper Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1485 | att-daily | hr | button[button] "Open Indra Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1486 | att-daily | hr | button[button] "Open Ishaan Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1487 | att-daily | hr | button[button] "Open Kavya Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1488 | att-daily | hr | button[button] "Open Kiran Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1489 | att-daily | hr | button[button] "Open Leela Stub's day" | 00-design-inventory §Attendance view 2 | loads data (4 calls) | WORKS |
| C1490 | att-daily | hr | button[button] "Open Manav Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1491 | att-daily | hr | button[button] "Open Meera Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1492 | att-daily | hr | button[button] "Open Morgan Demo's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1493 | att-daily | hr | button[button] "Open Neel Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1494 | att-daily | hr | button[button] "Open Pranav Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1495 | att-daily | hr | button[button] "Open Ritu Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1496 | att-daily | hr | button[button] "Open Sahil Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1497 | att-daily | hr | button[button] "Open Sam Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1498 | att-daily | hr | button[button] "Open Tanvi Stub's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1499 | att-daily | hr | button[button] "Open Tara Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1500 | att-daily | hr | button[button] "Open Uday Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1501 | att-daily | hr | button[button] "Open Varun Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1502 | att-daily | hr | button[button] "Open Vikram Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1503 | att-daily | hr | button[button] "Open Yash Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1504 | att-daily | hr | button[button] "Open Zoya Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C1505 | att-requests | hr | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 1110 ms → /analytics/hr/attendance#requests | WORKS |
| C1506 | att-requests | hr | (page) console errors | none | none | WORKS |
| C1507 | att-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1508 | att-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1509 | att-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1510 | att-requests | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C1511 | att-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1512 | att-requests | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1513 | att-requests | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1514 | att-requests | hr | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C1515 | att-requests | hr | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C1516 | att-requests | hr | a "Assets" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/assets | WORKS |
| C1517 | att-requests | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1518 | att-requests | hr | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1519 | att-requests | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1520 | att-requests | hr | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C1521 | att-requests | hr | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1522 | att-requests | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1523 | att-requests | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C1524 | att-requests | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1525 | att-requests | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C1526 | att-requests | hr | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1527 | att-requests | hr | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1528 | att-requests | hr | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1529 | att-requests | hr | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1530 | att-requests | hr | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1531 | att-requests | hr | button[button] "Pending" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1532 | att-requests | hr | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1533 | att-requests | hr | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1534 | att-requests | hr | button[button] "All types" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C1535 | att-requests | hr | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1536 | att-requests | hr | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C1537 | att-requests | hr | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (3 calls) | WORKS |
| C1538 | att-requests | hr | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1539 | att-requests | hr | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1540 | att-requests | hr | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C1541 | att-monthly | hr | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1128 ms → /analytics/hr/attendance#monthly | WORKS |
| C1542 | att-monthly | hr | (page) console errors | none | none | WORKS |
| C1543 | att-monthly | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1544 | att-monthly | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1545 | att-monthly | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1546 | att-monthly | hr | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C1547 | att-monthly | hr | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1548 | att-monthly | hr | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1549 | att-monthly | hr | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1550 | att-monthly | hr | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C1551 | att-monthly | hr | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C1552 | att-monthly | hr | a "Assets" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/assets | WORKS |
| C1553 | att-monthly | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1554 | att-monthly | hr | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1555 | att-monthly | hr | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1556 | att-monthly | hr | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C1557 | att-monthly | hr | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1558 | att-monthly | hr | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C1559 | att-monthly | hr | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C1560 | att-monthly | hr | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1561 | att-monthly | hr | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1562 | att-monthly | hr | button[button] "Summary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1563 | att-monthly | hr | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C1564 | att-monthly | hr | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1565 | att-monthly | hr | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1566 | att-monthly | hr | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C1567 | att-monthly | hr | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C1568 | att-monthly | hr | button[button] "Open Aditya Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1569 | att-monthly | hr | button[button] "Open Alex Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1570 | att-monthly | hr | button[button] "Open Anika Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1571 | att-monthly | hr | button[button] "Open Arjun Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1572 | att-monthly | hr | button[button] "Open Bhavna Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1573 | att-monthly | hr | button[button] "Open Chetan Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1574 | att-monthly | hr | button[button] "Open Diya Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1575 | att-monthly | hr | button[button] "Open Ela Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1576 | att-monthly | hr | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1577 | att-monthly | hr | button[button] "Open Farhan Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1578 | att-monthly | hr | button[button] "Open Gauri Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1579 | att-monthly | hr | button[button] "Open Hari Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1580 | att-monthly | hr | button[button] "Open Harper Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1581 | att-monthly | hr | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1582 | att-monthly | hr | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1583 | att-monthly | hr | button[button] "Open Jaya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1584 | att-monthly | hr | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1585 | att-monthly | hr | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1586 | att-monthly | hr | button[button] "Open Leela Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1587 | att-monthly | hr | button[button] "Open Manav Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1588 | att-monthly | hr | button[button] "Open Meera Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1589 | att-monthly | hr | button[button] "Open Morgan Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1590 | att-monthly | hr | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1591 | att-monthly | hr | button[button] "Open Nikhil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1592 | att-monthly | hr | button[button] "Open Nisha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1593 | att-monthly | hr | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1594 | att-monthly | hr | button[button] "Open Pranav Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1595 | att-monthly | hr | button[button] "Open Ritu Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1596 | att-monthly | hr | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1597 | att-monthly | hr | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1598 | att-monthly | hr | button[button] "Open Sahil Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1599 | att-monthly | hr | button[button] "Open Sam Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1600 | att-monthly | hr | button[button] "Open Sneha Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1601 | att-monthly | hr | button[button] "Open Tanvi Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1602 | att-monthly | hr | button[button] "Open Tara Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1603 | att-monthly | hr | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1604 | att-monthly | hr | button[button] "Open Uday Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1605 | att-monthly | hr | button[button] "Open Varun Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1606 | att-monthly | hr | button[button] "Open Vikram Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1607 | att-monthly | hr | button[button] "Open Yash Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1608 | att-monthly | hr | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C1609 | assets-analytics | hr | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 1114 ms → /analytics/hr/assets#analytics | WORKS |
| C1610 | assets-analytics | hr | (page) console errors | none | none | WORKS |
| C1611 | assets-analytics | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1612 | assets-analytics | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1613 | assets-analytics | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1614 | assets-analytics | hr | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C1615 | assets-analytics | hr | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1616 | assets-analytics | hr | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1617 | assets-analytics | hr | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1618 | assets-analytics | hr | a "People" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1619 | assets-analytics | hr | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1620 | assets-analytics | hr | a "Assets" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1621 | assets-analytics | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1622 | assets-analytics | hr | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1623 | assets-analytics | hr | button[button] "Category" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1624 | assets-analytics | hr | button[button] "Asset type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1625 | assets-analytics | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets?search=a#analytics | WORKS |
| C1626 | assets-analytics | hr | button[button] "Company" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1627 | assets-analytics | hr | button[button] "Model" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1628 | assets-analytics | hr | button[button] "Status" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1629 | assets-analytics | hr | button[button] "Owned or rented" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1630 | assets-analytics | hr | button[button] "Year added" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1631 | assets-analytics | hr | button[button] "Warranty" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1632 | assets-analytics | hr | button[button] "Age" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1633 | assets-analytics | hr | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1634 | assets-analytics | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1635 | assets-analytics | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1636 | assets-analytics | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1637 | assets-analytics | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#requests | WORKS |
| C1638 | assets-analytics | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1639 | assets-analytics | hr | button[button] "Joiner forms" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1640 | assets-analytics | hr | button[button] "Return form" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C1641 | assets-analytics | hr | button[button] "Total" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1642 | assets-analytics | hr | button[button] "Per person" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1643 | assets-analytics | hr | button[button] "Laptop" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1644 | assets-analytics | hr | button[button] "Monitor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1645 | assets-analytics | hr | button[button] "Keyboard" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1646 | assets-analytics | hr | button[button] "Mouse" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1647 | assets-analytics | hr | button[button] "Mobile phone" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1648 | assets-analytics | hr | button[button] "SIM card" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1649 | assets-analytics | hr | button[button] "Headset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1650 | assets-analytics | hr | button[button] "Docking station" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1651 | assets-analytics | hr | button[button] "Office chair" | 00-design-inventory §Assets; owner list 8 Dec | click blocked: type buttons wrapped under the chart. Fix: #314 (auto-merge on) | BROKEN |
| C1652 | assets-analytics | hr | button[button] "View in register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1653 | assets-analytics | hr | button[button] "RAM" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1654 | assets-analytics | hr | button[button] "Storage" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1655 | assets-analytics | hr | button[button] "Processor" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C1656 | assets-analytics | hr | button[button] "Open the register" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1657 | assets-register | hr | (page) load | 00-design-inventory §Assets register; < 3 s | 1045 ms → /analytics/hr/assets#register | WORKS |
| C1658 | assets-register | hr | (page) console errors | none | none | WORKS |
| C1659 | assets-register | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1660 | assets-register | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1661 | assets-register | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1662 | assets-register | hr | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C1663 | assets-register | hr | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1664 | assets-register | hr | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1665 | assets-register | hr | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1666 | assets-register | hr | a "People" | 00-design-inventory §Assets register | goes to /analytics/hr/people | WORKS |
| C1667 | assets-register | hr | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C1668 | assets-register | hr | a "Assets" | 00-design-inventory §Assets register | goes to /analytics/hr/assets | WORKS |
| C1669 | assets-register | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1670 | assets-register | hr | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1671 | assets-register | hr | button[button] "Category" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1672 | assets-register | hr | button[button] "Asset type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1673 | assets-register | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?search=a#register | WORKS |
| C1674 | assets-register | hr | button[button] "Company" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1675 | assets-register | hr | button[button] "Model" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1676 | assets-register | hr | button[button] "Status" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1677 | assets-register | hr | button[button] "Owned or rented" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1678 | assets-register | hr | button[button] "Year added" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1679 | assets-register | hr | button[button] "Warranty" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1680 | assets-register | hr | button[button] "Age" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1681 | assets-register | hr | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1682 | assets-register | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets register | goes to /analytics/hr/assets?rent=missing#register | WORKS |
| C1683 | assets-register | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#analytics | WORKS |
| C1684 | assets-register | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1685 | assets-register | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets register | goes to /analytics/hr/assets#requests | WORKS |
| C1686 | assets-register | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1687 | assets-register | hr | button[button] "By person" | 00-design-inventory §Assets register | updates the page | WORKS |
| C1688 | assets-register | hr | button[button] "By asset" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1689 | assets-register | hr | button[button] "CSV" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C1690 | assets-register | hr | button[button] "Story HS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1691 | assets-register | hr | button[button] "Story KB-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1692 | assets-register | hr | button[button] "Story L-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1693 | assets-register | hr | button[button] "Story PH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1694 | assets-register | hr | button[button] "Story MON-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1695 | assets-register | hr | button[button] "Story CH-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1696 | assets-register | hr | button[button] "Story SIM-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1697 | assets-register | hr | button[button] "Form form for Emery Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1698 | assets-register | hr | button[button] "Story DK-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1699 | assets-register | hr | button[button] "Story L-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1700 | assets-register | hr | button[button] "Story PH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1701 | assets-register | hr | button[button] "Story MON-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1702 | assets-register | hr | button[button] "Story CH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1703 | assets-register | hr | button[button] "Story SIM-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1704 | assets-register | hr | button[button] "Form form for Morgan Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1705 | assets-register | hr | button[button] "Story KB-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1706 | assets-register | hr | button[button] "Story L-23" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1707 | assets-register | hr | button[button] "Story PH-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1708 | assets-register | hr | button[button] "Story MS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1709 | assets-register | hr | button[button] "Story SIM-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1710 | assets-register | hr | button[button] "Form form for Hari Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1711 | assets-register | hr | button[button] "Story KB-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1712 | assets-register | hr | button[button] "Story L-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1713 | assets-register | hr | button[button] "Story MON-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1714 | assets-register | hr | button[button] "Story MS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1715 | assets-register | hr | button[button] "Story CH-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1716 | assets-register | hr | button[button] "Form form for Taylor Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1717 | assets-register | hr | button[button] "Story DK-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1718 | assets-register | hr | button[button] "Story L-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1719 | assets-register | hr | button[button] "Story PH-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1720 | assets-register | hr | button[button] "Story SIM-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1721 | assets-register | hr | button[button] "Form form for Alex Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1722 | assets-register | hr | button[button] "Story HS-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1723 | assets-register | hr | button[button] "Story L-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1724 | assets-register | hr | button[button] "Story MON-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1725 | assets-register | hr | button[button] "Story CH-01" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1726 | assets-register | hr | button[button] "Form form for Harper Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1727 | assets-register | hr | button[button] "Story KB-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1728 | assets-register | hr | button[button] "Story L-21" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1729 | assets-register | hr | button[button] "Story PH-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1730 | assets-register | hr | button[button] "Story SIM-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1731 | assets-register | hr | button[button] "Form form for Sneha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1732 | assets-register | hr | button[button] "Story L-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1733 | assets-register | hr | button[button] "Story MON-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1734 | assets-register | hr | button[button] "Story MS-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1735 | assets-register | hr | button[button] "Form form for Indra Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1736 | assets-register | hr | button[button] "Story L-31" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1737 | assets-register | hr | button[button] "Story PH-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1738 | assets-register | hr | button[button] "Story SIM-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1739 | assets-register | hr | button[button] "Return form for Kabir Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1740 | assets-register | hr | button[button] "Story L-32" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1741 | assets-register | hr | button[button] "Story PH-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1742 | assets-register | hr | button[button] "Story MON-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1743 | assets-register | hr | button[button] "Form form for Kavya Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1744 | assets-register | hr | button[button] "Story KB-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1745 | assets-register | hr | button[button] "Story L-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1746 | assets-register | hr | button[button] "Story MON-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1747 | assets-register | hr | button[button] "Form form for Kiran Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1748 | assets-register | hr | button[button] "Story KB-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1749 | assets-register | hr | button[button] "Story L-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1750 | assets-register | hr | button[button] "Story MON-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1751 | assets-register | hr | button[button] "Form form for Leela Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1752 | assets-register | hr | button[button] "Story HS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1753 | assets-register | hr | button[button] "Story L-26" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1754 | assets-register | hr | button[button] "Story MS-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1755 | assets-register | hr | button[button] "Form form for Pranav Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1756 | assets-register | hr | button[button] "Story L-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1757 | assets-register | hr | button[button] "Story L-35" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1758 | assets-register | hr | button[button] "Story MON-15" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1759 | assets-register | hr | button[button] "Form form for Rohan Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1760 | assets-register | hr | button[button] "Story HS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1761 | assets-register | hr | button[button] "Story L-28" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1762 | assets-register | hr | button[button] "Story MS-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1763 | assets-register | hr | button[button] "Form form for Tanvi Stub" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1764 | assets-register | hr | button[button] "Story L-33" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1765 | assets-register | hr | button[button] "Story L-34" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1766 | assets-register | hr | button[button] "Story MON-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1767 | assets-register | hr | button[button] "Form form for Zoya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1768 | assets-register | hr | button[button] "Story DK-02" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1769 | assets-register | hr | button[button] "Story L-30" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1770 | assets-register | hr | button[button] "Form form for Anika Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1771 | assets-register | hr | button[button] "Story PH-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1772 | assets-register | hr | button[button] "Story SIM-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1773 | assets-register | hr | button[button] "Form form for Arjun Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1774 | assets-register | hr | button[button] "Story L-22" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1775 | assets-register | hr | button[button] "Story MS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1776 | assets-register | hr | button[button] "Form form for Gauri Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1777 | assets-register | hr | button[button] "Story L-24" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1778 | assets-register | hr | button[button] "Story MS-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1779 | assets-register | hr | button[button] "Form form for Jaya Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1780 | assets-register | hr | button[button] "Story PH-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1781 | assets-register | hr | button[button] "Story SIM-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1782 | assets-register | hr | button[button] "Return form for Lakshmi Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1783 | assets-register | hr | button[button] "Story L-25" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1784 | assets-register | hr | button[button] "Story MS-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1785 | assets-register | hr | button[button] "Form form for Manav Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1786 | assets-register | hr | button[button] "Story L-14" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1787 | assets-register | hr | button[button] "Story MON-13" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1788 | assets-register | hr | button[button] "Form form for Neel Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1789 | assets-register | hr | button[button] "Story KB-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1790 | assets-register | hr | button[button] "Story L-19" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1791 | assets-register | hr | button[button] "Form form for Nikhil Fixture" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1792 | assets-register | hr | button[button] "Story MS-05" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1793 | assets-register | hr | button[button] "Story MS-09" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1794 | assets-register | hr | button[button] "Form form for Nisha Demo" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1795 | assets-register | hr | button[button] "Story L-16" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1796 | assets-register | hr | button[button] "Story MON-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1797 | assets-register | hr | button[button] "Form form for Pooja Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1798 | assets-register | hr | button[button] "Story HS-06" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1799 | assets-register | hr | button[button] "Story L-27" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1800 | assets-register | hr | button[button] "Form form for Ritu Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1801 | assets-register | hr | button[button] "Story L-12" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1802 | assets-register | hr | button[button] "Story MON-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1803 | assets-register | hr | button[button] "Form form for Riya Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1804 | assets-register | hr | button[button] "Story DK-03" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1805 | assets-register | hr | button[button] "Story L-04" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1806 | assets-register | hr | button[button] "Form form for Sam Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1807 | assets-register | hr | button[button] "Story L-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1808 | assets-register | hr | button[button] "Story MON-20" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1809 | assets-register | hr | button[button] "Form form for Tara Example" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1810 | assets-register | hr | button[button] "Story HS-07" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1811 | assets-register | hr | button[button] "Story L-29" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1812 | assets-register | hr | button[button] "Form form for Uday Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1813 | assets-register | hr | button[button] "Story KB-10" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1814 | assets-register | hr | button[button] "Form form for Aditya Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1815 | assets-register | hr | button[button] "Story KB-11" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1816 | assets-register | hr | button[button] "Form form for Diya Mock" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1817 | assets-register | hr | button[button] "Story KB-08" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1818 | assets-register | hr | button[button] "Form form for Farhan Dummy" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1819 | assets-register | hr | button[button] "Story MON-17" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1820 | assets-register | hr | button[button] "Form form for Ishaan Sample" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1821 | assets-register | hr | button[button] "Story L-18" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1822 | assets-register | hr | button[button] "Form form for Meera Test" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C1823 | assets-requests | hr | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 1013 ms → /analytics/hr/assets#requests | WORKS |
| C1824 | assets-requests | hr | (page) console errors | none | first run: 503 on signature images (synthetic seed stored cloud-style file keys the local store cannot read). Seed fixed; re-checked: none | WORKS |
| C1825 | assets-requests | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | first run: 503 on signature images (synthetic seed stored cloud-style file keys the local store cannot read). Seed fixed; re-checked: none | WORKS |
| C1826 | assets-requests | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1827 | assets-requests | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1828 | assets-requests | hr | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C1829 | assets-requests | hr | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1830 | assets-requests | hr | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1831 | assets-requests | hr | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1832 | assets-requests | hr | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/people | WORKS |
| C1833 | assets-requests | hr | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C1834 | assets-requests | hr | a "Assets" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets | WORKS |
| C1835 | assets-requests | hr | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1836 | assets-requests | hr | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1837 | assets-requests | hr | button[button] "Category" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1838 | assets-requests | hr | button[button] "Asset type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1839 | assets-requests | hr | input "Search by person, asset tag or model" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets?search=a#requests | WORKS |
| C1840 | assets-requests | hr | button[button] "Company" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1841 | assets-requests | hr | button[button] "Model" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1842 | assets-requests | hr | button[button] "Status" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1843 | assets-requests | hr | button[button] "Owned or rented" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1844 | assets-requests | hr | button[button] "Year added" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1845 | assets-requests | hr | button[button] "Warranty" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1846 | assets-requests | hr | button[button] "Age" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1847 | assets-requests | hr | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1848 | assets-requests | hr | button[button] "Rent not recorded for 1 item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1849 | assets-requests | hr | button[button] "Asset analytics Inventory, health, specs, lifecycle, cost" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#analytics | WORKS |
| C1850 | assets-requests | hr | button[button] "Asset register Who has what · every item" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/assets#register | WORKS |
| C1851 | assets-requests | hr | button[button] "Requests and movements Requests, asset forms, given and returned" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C1852 | assets-requests | hr | button[button] "Add asset New item or type" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1853 | assets-requests | hr | a "Open employee page" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /my-assets | WORKS |
| C1854 | assets-requests | hr | button[button] "Approve TKT-020" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1855 | assets-requests | hr | button[button] "Reject TKT-020" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1856 | assets-requests | hr | button[button] "Form (Approve the request first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Approve the request first" | DISABLED-WITH-REASON |
| C1857 | assets-requests | hr | button[button] "Approve TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1858 | assets-requests | hr | button[button] "Reject TKT-032" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1859 | assets-requests | hr | button[button] "Approve TKT-015" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1860 | assets-requests | hr | button[button] "Reject TKT-015" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1861 | assets-requests | hr | button[button] "Approve TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1862 | assets-requests | hr | button[button] "Reject TKT-026" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1863 | assets-requests | hr | button[button] "Approve TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1864 | assets-requests | hr | button[button] "Reject TKT-036" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1865 | assets-requests | hr | button[button] "Approve TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1866 | assets-requests | hr | button[button] "Reject TKT-004" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1867 | assets-requests | hr | button[button] "Approve TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1868 | assets-requests | hr | button[button] "Reject TKT-016" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1869 | assets-requests | hr | button[button] "Approve TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1870 | assets-requests | hr | button[button] "Reject TKT-021" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1871 | assets-requests | hr | button[button] "Mark ready TKT-022" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1872 | assets-requests | hr | button[button] "Form (No asset form for Give to a colleague: Handed over moves the item)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Give to a colleague: Handed over moves the item" | DISABLED-WITH-REASON |
| C1873 | assets-requests | hr | button[button] "Handed over TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1874 | assets-requests | hr | button[button] "Send a form for TKT-012" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1875 | assets-requests | hr | button[button] "Mark ready TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1876 | assets-requests | hr | a "Form AF-20261201-3955DA for TKT-007" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c187ec7d4c6bc22356c5757ca | WORKS |
| C1877 | assets-requests | hr | button[button] "Handed over TKT-023" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1878 | assets-requests | hr | button[button] "Mark ready TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1879 | assets-requests | hr | button[button] "Send a form for TKT-013" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1880 | assets-requests | hr | button[button] "Mark ready TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1881 | assets-requests | hr | a "Form AF-20261129-90A29E for TKT-008" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c83e5f2b68a852078e913fa10 | WORKS |
| C1882 | assets-requests | hr | button[button] "Mark ready TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1883 | assets-requests | hr | a "Form AF-20261128-DCCB67 for TKT-009" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c0affa91cacf7551a9d907317 | WORKS |
| C1884 | assets-requests | hr | button[button] "Mark ready TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1885 | assets-requests | hr | a "Form AF-20261126-AC6271 for TKT-010" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C1886 | assets-requests | hr | button[button] "Mark ready TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1887 | assets-requests | hr | a "Form AF-20261126-AEE2A6 for TKT-018" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c2ec340f116a561bb96126c77 | WORKS |
| C1888 | assets-requests | hr | button[button] "Approve (Waiting for Morgan Demo)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo" | DISABLED-WITH-REASON |
| C1889 | assets-requests | hr | button[button] "Reject (Waiting for Morgan Demo)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo" | DISABLED-WITH-REASON |
| C1890 | assets-requests | hr | button[button] "Form (Waiting for Morgan Demo (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Morgan Demo (manager) first" | DISABLED-WITH-REASON |
| C1891 | assets-requests | hr | button[button] "Approve (Waiting for Vikram Sample)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample" | DISABLED-WITH-REASON |
| C1892 | assets-requests | hr | button[button] "Reject (Waiting for Vikram Sample)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample" | DISABLED-WITH-REASON |
| C1893 | assets-requests | hr | button[button] "Form (Waiting for Vikram Sample (manager) first)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Waiting for Vikram Sample (manager) first" | DISABLED-WITH-REASON |
| C1894 | assets-requests | hr | button[button] "Form (Not approved: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Not approved: no form" | DISABLED-WITH-REASON |
| C1895 | assets-requests | hr | a "Form AF-20261202-E2D766 for TKT-027" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cd0a3fc299c76180ce2f7f916 | WORKS |
| C1896 | assets-requests | hr | a "Form AF-20261128-E02BA6 for TKT-028" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c50815a361a668d57b7013694 | WORKS |
| C1897 | assets-requests | hr | button[button] "Form (Cancelled: no form)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "Cancelled: no form" | DISABLED-WITH-REASON |
| C1898 | assets-requests | hr | button[button] "Form (No asset form for Lost or stolen)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Lost or stolen" | DISABLED-WITH-REASON |
| C1899 | assets-requests | hr | a "Form AF-20261105-7B61BF for TKT-011" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/ce1fc3a5b0758f1a3a917c000 | WORKS |
| C1900 | assets-requests | hr | a "Form AF-20261031-BDB604 for TKT-019" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cfa3a9a1a2bcfced91091e98f | WORKS |
| C1901 | assets-requests | hr | a "Form AF-20261026-629802 for TKT-029" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c348d9f06a191499ed766d72d | WORKS |
| C1902 | assets-requests | hr | button[button] "Form (No asset form for Repair or damage)" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No asset form for Repair or damage" | DISABLED-WITH-REASON |
| C1903 | assets-requests | hr | button[button] "+ New asset forms" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C1904 | assets-requests | hr | a "AF-20261202-E2D766" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cd0a3fc299c76180ce2f7f916 | WORKS |
| C1905 | assets-requests | hr | a "AF-20261201-3955DA" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c187ec7d4c6bc22356c5757ca | WORKS |
| C1906 | assets-requests | hr | a "AF-20261129-90A29E" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c83e5f2b68a852078e913fa10 | WORKS |
| C1907 | assets-requests | hr | a "AF-20261128-E02BA6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c50815a361a668d57b7013694 | WORKS |
| C1908 | assets-requests | hr | a "AF-20261128-DCCB67" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c0affa91cacf7551a9d907317 | WORKS |
| C1909 | assets-requests | hr | a "AF-20261126-AEE2A6" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c2ec340f116a561bb96126c77 | WORKS |
| C1910 | assets-requests | hr | a "AF-20261126-AC6271" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C1911 | assets-requests | hr | a "AF-20261124-F325B3" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /asset-forms/c28d4bf4ea477267c38d55c10 | WORKS |
| C1912 | my-assets | hr | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 905 ms → /my-assets | WORKS |
| C1913 | my-assets | hr | (page) console errors | none | none | WORKS |
| C1914 | my-assets | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1915 | my-assets | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1916 | my-assets | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1917 | my-assets | hr | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C1918 | my-assets | hr | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1919 | my-assets | hr | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C1920 | my-assets | hr | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1921 | my-assets | hr | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1922 | my-assets | hr | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1923 | my-assets | hr | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1924 | my-assets | hr | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1925 | my-assets | hr | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1926 | my-assets | hr | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1927 | my-assets | hr | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1928 | my-assets | hr | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1929 | my-assets | hr | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C1930 | my-assets | hr | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C1931 | my-assets-waiting | hr | (page) load | Block 7 item 8 (manager step); < 3 s | 930 ms → /my-assets?tab=waiting | WORKS |
| C1932 | my-assets-waiting | hr | (page) console errors | none | none | WORKS |
| C1933 | my-assets-waiting | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1934 | my-assets-waiting | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1935 | my-assets-waiting | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1936 | my-assets-waiting | hr | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C1937 | my-assets-waiting | hr | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1938 | my-assets-waiting | hr | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C1939 | my-assets-waiting | hr | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1940 | my-assets-waiting | hr | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1941 | my-assets-waiting | hr | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1942 | my-assets-waiting | hr | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1943 | my-assets-waiting | hr | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C1944 | asset-forms | hr | (page) load | owner list 8 Dec (#287 regression); < 3 s | 890 ms → /asset-forms | WORKS |
| C1945 | asset-forms | hr | (page) console errors | none | none | WORKS |
| C1946 | asset-forms | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1947 | asset-forms | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1948 | asset-forms | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1949 | asset-forms | hr | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C1950 | asset-forms | hr | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1951 | asset-forms | hr | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C1952 | asset-forms | hr | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C1953 | dashboard | hr | (page) load | sidebar: owner Phase 2; < 3 s | 1331 ms → /dashboard | WORKS |
| C1954 | dashboard | hr | (page) console errors | none | none | WORKS |
| C1955 | dashboard | hr | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C1956 | dashboard | hr | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C1957 | dashboard | hr | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C1958 | dashboard | hr | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1959 | dashboard | hr | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1960 | dashboard | hr | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1961 | dashboard | hr | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1962 | dashboard | hr | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1963 | dashboard | hr | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1964 | dashboard | hr | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1965 | dashboard | hr | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1966 | dashboard | hr | button[button] "10 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1967 | dashboard | hr | button[button] "11 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1968 | dashboard | hr | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C1969 | dashboard | hr | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1970 | dashboard | hr | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1971 | dashboard | hr | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1972 | dashboard | hr | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1973 | dashboard | hr | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1974 | dashboard | hr | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1975 | dashboard | hr | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1976 | dashboard | hr | button[button] "Open leave analysis for Harper Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1977 | dashboard | hr | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1978 | dashboard | hr | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1979 | dashboard | hr | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1980 | dashboard | hr | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1981 | dashboard | hr | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1982 | dashboard | hr | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1983 | dashboard | hr | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1984 | dashboard | hr | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1985 | dashboard | hr | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1986 | dashboard | hr | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1987 | dashboard | hr | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1988 | dashboard | hr | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1989 | dashboard | hr | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1990 | dashboard | hr | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1991 | dashboard | hr | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1992 | dashboard | hr | button[button] "2026-12-08: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1993 | dashboard | hr | button[button] "2026-12-09: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1994 | dashboard | hr | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1995 | dashboard | hr | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1996 | dashboard | hr | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1997 | dashboard | hr | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1998 | dashboard | hr | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C1999 | dashboard | hr | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2000 | dashboard | hr | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2001 | dashboard | hr | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2002 | dashboard | hr | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2003 | dashboard | hr | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2004 | dashboard | hr | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2005 | dashboard | hr | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2006 | dashboard | hr | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2007 | dashboard | hr | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2008 | dashboard | hr | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2009 | dashboard | hr | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2010 | dashboard | hr | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2011 | dashboard | hr | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2012 | dashboard | hr | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2013 | dashboard | hr | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2014 | dashboard | hr | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2015 | dashboard | hr | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2016 | dashboard | hr | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2017 | dashboard | hr | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2018 | dashboard | hr | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2019 | dashboard | hr | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2020 | people | manager | (page) load | 00-design-inventory §People; < 3 s | 920 ms → /analytics/hr/people | WORKS |
| C2021 | people | manager | (page) console errors | none | none | WORKS |
| C2022 | people | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2023 | people | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2024 | people | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2025 | people | manager | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2026 | people | manager | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2027 | people | manager | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2028 | people | manager | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2029 | people | manager | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C2030 | people | manager | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C2031 | people | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C2032 | people | manager | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C2033 | people | manager | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C2034 | people | manager | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C2035 | people | manager | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C2036 | people | manager | button[button] "Last working days 1" | 00-design-inventory §People | updates the page | WORKS |
| C2037 | people | manager | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2038 | people | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2039 | people | manager | button[button] "Joining 0" | 00-design-inventory §People | updates the page | WORKS |
| C2040 | people | manager | button[button] "Birthdays 0" | 00-design-inventory §People | updates the page | WORKS |
| C2041 | people | manager | button[button] "Work anniversaries 1" | 00-design-inventory §People | updates the page | WORKS |
| C2042 | people | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §People | updates the page | WORKS |
| C2043 | people | manager | button[button] "Everyone 11" | 00-design-inventory §People | updates the page | WORKS |
| C2044 | att-analytics | manager | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 1010 ms → /analytics/hr/attendance#analytics | WORKS |
| C2045 | att-analytics | manager | (page) console errors | none | none | WORKS |
| C2046 | att-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2047 | att-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2048 | att-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2049 | att-analytics | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2050 | att-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2051 | att-analytics | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2052 | att-analytics | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2053 | att-analytics | manager | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C2054 | att-analytics | manager | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C2055 | att-analytics | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2056 | att-analytics | manager | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2057 | att-analytics | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2058 | att-analytics | manager | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C2059 | att-analytics | manager | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2060 | att-analytics | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2061 | att-analytics | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C2062 | att-analytics | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2063 | att-analytics | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2064 | att-daily | manager | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 1009 ms → /analytics/hr/attendance#daily | WORKS |
| C2065 | att-daily | manager | (page) console errors | none | none | WORKS |
| C2066 | att-daily | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2067 | att-daily | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2068 | att-daily | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2069 | att-daily | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2070 | att-daily | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2071 | att-daily | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2072 | att-daily | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2073 | att-daily | manager | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C2074 | att-daily | manager | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C2075 | att-daily | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2076 | att-daily | manager | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2077 | att-daily | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2078 | att-daily | manager | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C2079 | att-daily | manager | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2080 | att-daily | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2081 | att-daily | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2082 | att-daily | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2083 | att-daily | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2084 | att-daily | manager | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2085 | att-daily | manager | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C2086 | att-daily | manager | button[button] "No record yet 5" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2087 | att-daily | manager | button[button] "Corrections waiting 1" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C2088 | att-daily | manager | button[button] "Expected 6 0 off today" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2089 | att-daily | manager | button[button] "Present 6 −4 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2090 | att-daily | manager | button[button] "Came late 0 −3 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2091 | att-daily | manager | button[button] "On leave 0 −1 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2092 | att-daily | manager | button[button] "No-show 0 0 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2093 | att-daily | manager | button[button] "Missing punch-out 0 —" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2094 | att-daily | manager | button[button] "Open Indra Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2095 | att-daily | manager | button[button] "Open Ishaan Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2096 | att-daily | manager | button[button] "Open Kavya Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2097 | att-daily | manager | button[button] "Open Kiran Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2098 | att-daily | manager | button[button] "Open Neel Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2099 | att-daily | manager | button[button] "Open Zoya Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2100 | att-requests | manager | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 971 ms → /analytics/hr/attendance#requests | WORKS |
| C2101 | att-requests | manager | (page) console errors | none | none | WORKS |
| C2102 | att-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2103 | att-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2104 | att-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2105 | att-requests | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2106 | att-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2107 | att-requests | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2108 | att-requests | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2109 | att-requests | manager | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C2110 | att-requests | manager | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C2111 | att-requests | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2112 | att-requests | manager | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2113 | att-requests | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2114 | att-requests | manager | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2115 | att-requests | manager | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2116 | att-requests | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2117 | att-requests | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C2118 | att-requests | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2119 | att-requests | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2120 | att-requests | manager | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2121 | att-requests | manager | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2122 | att-requests | manager | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2123 | att-requests | manager | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2124 | att-requests | manager | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2125 | att-requests | manager | button[button] "Pending" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2126 | att-requests | manager | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2127 | att-requests | manager | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2128 | att-requests | manager | button[button] "All types" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2129 | att-requests | manager | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2130 | att-requests | manager | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2131 | att-requests | manager | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2132 | att-requests | manager | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2133 | att-requests | manager | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2134 | att-requests | manager | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2135 | att-monthly | manager | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1029 ms → /analytics/hr/attendance#monthly | WORKS |
| C2136 | att-monthly | manager | (page) console errors | none | none | WORKS |
| C2137 | att-monthly | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2138 | att-monthly | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2139 | att-monthly | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2140 | att-monthly | manager | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2141 | att-monthly | manager | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2142 | att-monthly | manager | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2143 | att-monthly | manager | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2144 | att-monthly | manager | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C2145 | att-monthly | manager | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C2146 | att-monthly | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2147 | att-monthly | manager | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2148 | att-monthly | manager | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2149 | att-monthly | manager | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C2150 | att-monthly | manager | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2151 | att-monthly | manager | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2152 | att-monthly | manager | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C2153 | att-monthly | manager | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2154 | att-monthly | manager | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2155 | att-monthly | manager | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2156 | att-monthly | manager | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2157 | att-monthly | manager | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2158 | att-monthly | manager | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2159 | att-monthly | manager | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2160 | att-monthly | manager | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C2161 | att-monthly | manager | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2162 | att-monthly | manager | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2163 | att-monthly | manager | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2164 | att-monthly | manager | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2165 | att-monthly | manager | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2166 | att-monthly | manager | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2167 | att-monthly | manager | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2168 | att-monthly | manager | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2169 | att-monthly | manager | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2170 | att-monthly | manager | button[button] "Open Taylor Demo's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2171 | att-monthly | manager | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2172 | assets-analytics | manager | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 964 ms → /analytics/hr/people | WORKS |
| C2173 | assets-analytics | manager | (page) console errors | none | none | WORKS |
| C2174 | assets-analytics | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2175 | assets-analytics | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2176 | assets-analytics | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2177 | assets-analytics | manager | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2178 | assets-analytics | manager | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2179 | assets-analytics | manager | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2180 | assets-analytics | manager | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2181 | assets-analytics | manager | a "People" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2182 | assets-analytics | manager | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2183 | assets-analytics | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2184 | assets-analytics | manager | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2185 | assets-analytics | manager | button[button] "Employment type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2186 | assets-analytics | manager | input "Search employee by name" | 00-design-inventory §Assets; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2187 | assets-analytics | manager | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2188 | assets-analytics | manager | button[button] "Last working days 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2189 | assets-analytics | manager | button[button] "Probation ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2190 | assets-analytics | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2191 | assets-analytics | manager | button[button] "Joining 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2192 | assets-analytics | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2193 | assets-analytics | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2194 | assets-analytics | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2195 | assets-analytics | manager | button[button] "Everyone 11" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2196 | assets-register | manager | (page) load | 00-design-inventory §Assets register; < 3 s | 958 ms → /analytics/hr/people | WORKS |
| C2197 | assets-register | manager | (page) console errors | none | none | WORKS |
| C2198 | assets-register | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2199 | assets-register | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2200 | assets-register | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2201 | assets-register | manager | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2202 | assets-register | manager | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2203 | assets-register | manager | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2204 | assets-register | manager | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2205 | assets-register | manager | a "People" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2206 | assets-register | manager | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C2207 | assets-register | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2208 | assets-register | manager | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2209 | assets-register | manager | button[button] "Employment type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2210 | assets-register | manager | input "Search employee by name" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2211 | assets-register | manager | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2212 | assets-register | manager | button[button] "Last working days 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2213 | assets-register | manager | button[button] "Probation ending —" | 00-design-inventory §Assets register | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2214 | assets-register | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets register | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2215 | assets-register | manager | button[button] "Joining 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2216 | assets-register | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2217 | assets-register | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2218 | assets-register | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2219 | assets-register | manager | button[button] "Everyone 11" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2220 | assets-requests | manager | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 946 ms → /analytics/hr/people | WORKS |
| C2221 | assets-requests | manager | (page) console errors | none | none | WORKS |
| C2222 | assets-requests | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2223 | assets-requests | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2224 | assets-requests | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2225 | assets-requests | manager | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2226 | assets-requests | manager | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2227 | assets-requests | manager | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2228 | assets-requests | manager | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2229 | assets-requests | manager | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2230 | assets-requests | manager | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2231 | assets-requests | manager | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2232 | assets-requests | manager | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2233 | assets-requests | manager | button[button] "Employment type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2234 | assets-requests | manager | input "Search employee by name" | 00-design-inventory §Assets requests; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2235 | assets-requests | manager | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2236 | assets-requests | manager | button[button] "Last working days 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2237 | assets-requests | manager | button[button] "Probation ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2238 | assets-requests | manager | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2239 | assets-requests | manager | button[button] "Joining 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2240 | assets-requests | manager | button[button] "Birthdays 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2241 | assets-requests | manager | button[button] "Work anniversaries 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2242 | assets-requests | manager | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2243 | assets-requests | manager | button[button] "Everyone 11" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2244 | my-assets | manager | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 905 ms → /my-assets | WORKS |
| C2245 | my-assets | manager | (page) console errors | none | none | WORKS |
| C2246 | my-assets | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2247 | my-assets | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2248 | my-assets | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2249 | my-assets | manager | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2250 | my-assets | manager | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2251 | my-assets | manager | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2252 | my-assets | manager | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2253 | my-assets | manager | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2254 | my-assets | manager | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2255 | my-assets | manager | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2256 | my-assets | manager | button[button] "Waiting for you 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2257 | my-assets | manager | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2258 | my-assets | manager | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2259 | my-assets | manager | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2260 | my-assets | manager | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2261 | my-assets | manager | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2262 | my-assets | manager | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2263 | my-assets | manager | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2264 | my-assets-waiting | manager | (page) load | Block 7 item 8 (manager step); < 3 s | 915 ms → /my-assets?tab=waiting | WORKS |
| C2265 | my-assets-waiting | manager | (page) console errors | none | none | WORKS |
| C2266 | my-assets-waiting | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2267 | my-assets-waiting | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2268 | my-assets-waiting | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2269 | my-assets-waiting | manager | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2270 | my-assets-waiting | manager | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2271 | my-assets-waiting | manager | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2272 | my-assets-waiting | manager | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2273 | my-assets-waiting | manager | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2274 | my-assets-waiting | manager | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2275 | my-assets-waiting | manager | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2276 | my-assets-waiting | manager | button[button] "Waiting for you 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2277 | my-assets-waiting | manager | textarea "Note for TKT-002" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2278 | my-assets-waiting | manager | button[button] "Approve TKT-002" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2279 | my-assets-waiting | manager | button[button] "Not approve TKT-002" | Block 7 item 8 (manager step) | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2280 | asset-forms | manager | (page) load | owner list 8 Dec (#287 regression); < 3 s | 899 ms → /asset-forms | WORKS |
| C2281 | asset-forms | manager | (page) console errors | none | none | WORKS |
| C2282 | asset-forms | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2283 | asset-forms | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2284 | asset-forms | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2285 | asset-forms | manager | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2286 | asset-forms | manager | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2287 | asset-forms | manager | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2288 | asset-forms | manager | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2289 | dashboard | manager | (page) load | sidebar: owner Phase 2; < 3 s | 1286 ms → /dashboard | WORKS |
| C2290 | dashboard | manager | (page) console errors | none | none | WORKS |
| C2291 | dashboard | manager | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2292 | dashboard | manager | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2293 | dashboard | manager | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2294 | dashboard | manager | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2295 | dashboard | manager | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2296 | dashboard | manager | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2297 | dashboard | manager | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2298 | dashboard | manager | button[button] "Break" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2299 | dashboard | manager | button[button] "Meeting" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2300 | dashboard | manager | button[button] "Call" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2301 | dashboard | manager | button "End Day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2302 | dashboard | manager | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2303 | dashboard | manager | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2304 | dashboard | manager | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2305 | dashboard | manager | button[button] "0 active company projects" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2306 | dashboard | manager | button[button] "4 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2307 | dashboard | manager | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2308 | dashboard | manager | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2309 | dashboard | manager | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2310 | dashboard | manager | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2311 | dashboard | manager | button[button] "Create announcement" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2312 | dashboard | manager | button[button] "Edit latest announcement" | sidebar: owner Phase 2 | disabled: "Edit latest announcement" | DISABLED-WITH-REASON |
| C2313 | dashboard | manager | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2314 | dashboard | manager | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2315 | dashboard | manager | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2316 | dashboard | manager | button[button] "Open leave analysis for Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2317 | dashboard | manager | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2318 | dashboard | manager | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2319 | dashboard | manager | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2320 | dashboard | manager | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2321 | dashboard | manager | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2322 | dashboard | manager | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2323 | dashboard | manager | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2324 | dashboard | manager | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2325 | dashboard | manager | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2326 | dashboard | manager | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2327 | dashboard | manager | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2328 | dashboard | manager | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2329 | dashboard | manager | button[button] "2026-12-05: Late · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2330 | dashboard | manager | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2331 | dashboard | manager | button[button] "2026-12-07: Absent" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2332 | dashboard | manager | button[button] "2026-12-08: Working · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2333 | dashboard | manager | button[button] "2026-12-09: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2334 | dashboard | manager | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2335 | dashboard | manager | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2336 | dashboard | manager | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2337 | dashboard | manager | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2338 | dashboard | manager | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2339 | dashboard | manager | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2340 | dashboard | manager | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2341 | dashboard | manager | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2342 | dashboard | manager | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2343 | dashboard | manager | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2344 | dashboard | manager | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2345 | dashboard | manager | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2346 | dashboard | manager | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2347 | dashboard | manager | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2348 | dashboard | manager | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2349 | dashboard | manager | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2350 | dashboard | manager | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2351 | dashboard | manager | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2352 | dashboard | manager | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2353 | dashboard | manager | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2354 | dashboard | manager | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2355 | dashboard | manager | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2356 | dashboard | manager | button[button] "Total late marks: 1. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2357 | dashboard | manager | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2358 | dashboard | manager | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2359 | dashboard | manager | button[button] "Total absent days: 1. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2360 | dashboard | manager | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2361 | dashboard | manager | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2362 | dashboard | manager | button[button] "MD Morgan Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2363 | dashboard | manager | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2364 | dashboard | manager | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2365 | dashboard | manager | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2366 | dashboard | manager | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2367 | dashboard | manager | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2368 | dashboard | manager | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2369 | dashboard | manager | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2370 | dashboard | manager | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2371 | dashboard | manager | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2372 | dashboard | manager | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2373 | dashboard | manager | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2374 | dashboard | manager | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2375 | dashboard | manager | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2376 | dashboard | manager | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2377 | dashboard | manager | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2378 | dashboard | manager | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2379 | dashboard | manager | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2380 | dashboard | manager | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2381 | dashboard | manager | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2382 | dashboard | manager | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2383 | dashboard | manager | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2384 | dashboard | manager | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2385 | dashboard | manager | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2386 | dashboard | manager | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2387 | dashboard | manager | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2388 | dashboard | manager | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2389 | dashboard | manager | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2390 | dashboard | manager | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2391 | dashboard | manager | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2392 | dashboard | manager | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2393 | dashboard | manager | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2394 | dashboard | manager | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2395 | dashboard | manager | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2396 | dashboard | manager | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2397 | dashboard | manager | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2398 | dashboard | manager | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2399 | dashboard | manager | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2400 | dashboard | manager | button[button] "Tue 1 Dec 9:52 AM – 7:08 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2401 | dashboard | manager | button[button] "Wed 2 Dec 10:02 AM – 7:28 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2402 | dashboard | manager | button[button] "Thu 3 Dec 9:18 AM – 6:48 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2403 | dashboard | manager | button[button] "Fri 4 Dec 9:59 AM – 7:26 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2404 | dashboard | manager | button[button] "Sat 5 Dec 11:05 AM – 8:30 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2405 | dashboard | manager | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2406 | dashboard | manager | button[button] "Mon 7 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2407 | dashboard | manager | button[button] "Tue 8 Dec 10:01 AM – 11:51 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2408 | dashboard | manager | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2409 | dashboard | manager | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2410 | dashboard | manager | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2411 | dashboard | manager | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2412 | dashboard | manager | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2413 | dashboard | manager | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2414 | dashboard | manager | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2415 | people | teamlead | (page) load | 00-design-inventory §People; < 3 s | 878 ms → /analytics/hr/people | WORKS |
| C2416 | people | teamlead | (page) console errors | none | none | WORKS |
| C2417 | people | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2418 | people | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2419 | people | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2420 | people | teamlead | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2421 | people | teamlead | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2422 | people | teamlead | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2423 | people | teamlead | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2424 | people | teamlead | a "People" | 00-design-inventory §People | updates the page | WORKS |
| C2425 | people | teamlead | a "Attendance" | 00-design-inventory §People | goes to /analytics/hr/attendance | WORKS |
| C2426 | people | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §People | opens a dialog | WORKS |
| C2427 | people | teamlead | button[button] "Department" | 00-design-inventory §People | updates the page | WORKS |
| C2428 | people | teamlead | button[button] "Employment type" | 00-design-inventory §People | updates the page | WORKS |
| C2429 | people | teamlead | input "Search employee by name" | 00-design-inventory §People | loads data (1 calls) | WORKS |
| C2430 | people | teamlead | button[button] "Reset" | 00-design-inventory §People | updates the page | WORKS |
| C2431 | people | teamlead | button[button] "Last working days 1" | 00-design-inventory §People | updates the page | WORKS |
| C2432 | people | teamlead | button[button] "Probation ending —" | 00-design-inventory §People | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2433 | people | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §People | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2434 | people | teamlead | button[button] "Joining 0" | 00-design-inventory §People | updates the page | WORKS |
| C2435 | people | teamlead | button[button] "Birthdays 0" | 00-design-inventory §People | updates the page | WORKS |
| C2436 | people | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §People | updates the page | WORKS |
| C2437 | people | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §People | already the selected option; clicking it again keeps the view | WORKS |
| C2438 | people | teamlead | button[button] "Everyone 10" | 00-design-inventory §People | updates the page | WORKS |
| C2439 | att-analytics | teamlead | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 989 ms → /analytics/hr/attendance#analytics | WORKS |
| C2440 | att-analytics | teamlead | (page) console errors | none | none | WORKS |
| C2441 | att-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2442 | att-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2443 | att-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2444 | att-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2445 | att-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2446 | att-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2447 | att-analytics | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2448 | att-analytics | teamlead | a "People" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/people | WORKS |
| C2449 | att-analytics | teamlead | a "Attendance" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance | WORKS |
| C2450 | att-analytics | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2451 | att-analytics | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2452 | att-analytics | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2453 | att-analytics | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 1 | loads data (1 calls) | WORKS |
| C2454 | att-analytics | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2455 | att-analytics | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 1 | already the selected option; clicking it again keeps the view | WORKS |
| C2456 | att-analytics | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#daily | WORKS |
| C2457 | att-analytics | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 1 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2458 | att-analytics | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 1 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2459 | att-daily | teamlead | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 981 ms → /analytics/hr/attendance#daily | WORKS |
| C2460 | att-daily | teamlead | (page) console errors | none | none | WORKS |
| C2461 | att-daily | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2462 | att-daily | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2463 | att-daily | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2464 | att-daily | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2465 | att-daily | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2466 | att-daily | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2467 | att-daily | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2468 | att-daily | teamlead | a "People" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/people | WORKS |
| C2469 | att-daily | teamlead | a "Attendance" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance | WORKS |
| C2470 | att-daily | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2471 | att-daily | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2472 | att-daily | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2473 | att-daily | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 2 | loads data (2 calls) | WORKS |
| C2474 | att-daily | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2475 | att-daily | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2476 | att-daily | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C2477 | att-daily | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2478 | att-daily | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2479 | att-daily | teamlead | button[button] "Previous" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2480 | att-daily | teamlead | button[button] "Next" | 00-design-inventory §Attendance view 2 | disabled: "This is today: there are no later days yet" | DISABLED-WITH-REASON |
| C2481 | att-daily | teamlead | button[button] "No record yet 4" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2482 | att-daily | teamlead | button[button] "Corrections waiting 1" | 00-design-inventory §Attendance view 2 | goes to /analytics/hr/attendance#requests | WORKS |
| C2483 | att-daily | teamlead | button[button] "Expected 6 0 off today" | 00-design-inventory §Attendance view 2 | already the selected option; clicking it again keeps the view | WORKS |
| C2484 | att-daily | teamlead | button[button] "Present 6 −3 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2485 | att-daily | teamlead | button[button] "Came late 0 −3 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2486 | att-daily | teamlead | button[button] "On leave 0 −1 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2487 | att-daily | teamlead | button[button] "No-show 0 0 vs yesterday" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2488 | att-daily | teamlead | button[button] "Missing punch-out 0 —" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2489 | att-daily | teamlead | button[button] "Open Indra Test's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2490 | att-daily | teamlead | button[button] "Open Ishaan Sample's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2491 | att-daily | teamlead | button[button] "Open Kavya Fixture's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2492 | att-daily | teamlead | button[button] "Open Kiran Example's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2493 | att-daily | teamlead | button[button] "Open Neel Mock's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2494 | att-daily | teamlead | button[button] "Open Zoya Dummy's day" | 00-design-inventory §Attendance view 2 | loads data (1 calls) | WORKS |
| C2495 | att-requests | teamlead | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 991 ms → /analytics/hr/attendance#requests | WORKS |
| C2496 | att-requests | teamlead | (page) console errors | none | none | WORKS |
| C2497 | att-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2498 | att-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2499 | att-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2500 | att-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2501 | att-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2502 | att-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2503 | att-requests | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2504 | att-requests | teamlead | a "People" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/people | WORKS |
| C2505 | att-requests | teamlead | a "Attendance" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance | WORKS |
| C2506 | att-requests | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2507 | att-requests | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2508 | att-requests | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2509 | att-requests | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2510 | att-requests | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2511 | att-requests | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2512 | att-requests | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#daily | WORKS |
| C2513 | att-requests | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2514 | att-requests | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 3 | goes to /analytics/hr/attendance#monthly | WORKS |
| C2515 | att-requests | teamlead | button[button] "Raised" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2516 | att-requests | teamlead | input[date] "Request for" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2517 | att-requests | teamlead | button[button] "Sort" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2518 | att-requests | teamlead | button[button] "My team" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2519 | att-requests | teamlead | button[button] "All" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2520 | att-requests | teamlead | button[button] "Pending" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C2521 | att-requests | teamlead | button[button] "Approved" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2522 | att-requests | teamlead | button[button] "Rejected" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2523 | att-requests | teamlead | button[button] "All types" | 00-design-inventory §Attendance view 3 | already the selected option; clicking it again keeps the view | WORKS |
| C2524 | att-requests | teamlead | button[button] "Corrections" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2525 | att-requests | teamlead | button[button] "Leave" | 00-design-inventory §Attendance view 3 | loads data (1 calls) | WORKS |
| C2526 | att-requests | teamlead | button[button] "Other approvals" | 00-design-inventory §Attendance view 3 | loads data (2 calls) | WORKS |
| C2527 | att-requests | teamlead | button[button] "Approve" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2528 | att-requests | teamlead | button[button] "Reject" | 00-design-inventory §Attendance view 3 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2529 | att-requests | teamlead | button[button] "Transfer to…" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2530 | att-monthly | teamlead | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 1012 ms → /analytics/hr/attendance#monthly | WORKS |
| C2531 | att-monthly | teamlead | (page) console errors | none | none | WORKS |
| C2532 | att-monthly | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2533 | att-monthly | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2534 | att-monthly | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2535 | att-monthly | teamlead | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2536 | att-monthly | teamlead | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2537 | att-monthly | teamlead | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2538 | att-monthly | teamlead | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2539 | att-monthly | teamlead | a "People" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/people | WORKS |
| C2540 | att-monthly | teamlead | a "Attendance" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance | WORKS |
| C2541 | att-monthly | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2542 | att-monthly | teamlead | button[button] "Department" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2543 | att-monthly | teamlead | button[button] "Employment type" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2544 | att-monthly | teamlead | input "Search employee by name" | 00-design-inventory §Attendance view 4 | loads data (2 calls) | WORKS |
| C2545 | att-monthly | teamlead | button[button] "Reset" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2546 | att-monthly | teamlead | button[button] "Attendance analytics Trends, patterns and business insights" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#analytics | WORKS |
| C2547 | att-monthly | teamlead | button[button] "Daily register Who is in today, every session · download for management" | 00-design-inventory §Attendance view 4 | goes to /analytics/hr/attendance#daily | WORKS |
| C2548 | att-monthly | teamlead | button[button] "Requests Approve or reject leave and corrections" | 00-design-inventory §Attendance view 4 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2549 | att-monthly | teamlead | button[button] "Monthly register The month's final data, used for salary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2550 | att-monthly | teamlead | button[button] "Summary" | 00-design-inventory §Attendance view 4 | already the selected option; clicking it again keeps the view | WORKS |
| C2551 | att-monthly | teamlead | button[button] "Day by day" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2552 | att-monthly | teamlead | button[button] "Download for people shown" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2553 | att-monthly | teamlead | button[button] "CSV package (.zip)" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2554 | att-monthly | teamlead | button[button] "Previous" | 00-design-inventory §Attendance view 4 | loads data (1 calls) | WORKS |
| C2555 | att-monthly | teamlead | button[button] "Next" | 00-design-inventory §Attendance view 4 | disabled: "This is this month: there are no later months yet" | DISABLED-WITH-REASON |
| C2556 | att-monthly | teamlead | button[button] "Open Emery Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2557 | att-monthly | teamlead | button[button] "Open Indra Test's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2558 | att-monthly | teamlead | button[button] "Open Ishaan Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2559 | att-monthly | teamlead | button[button] "Open Kavya Fixture's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2560 | att-monthly | teamlead | button[button] "Open Kiran Example's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2561 | att-monthly | teamlead | button[button] "Open Neel Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2562 | att-monthly | teamlead | button[button] "Open Pooja Mock's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2563 | att-monthly | teamlead | button[button] "Open Riya Sample's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2564 | att-monthly | teamlead | button[button] "Open Rohan Stub's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2565 | att-monthly | teamlead | button[button] "Open Zoya Dummy's month" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2566 | assets-analytics | teamlead | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 967 ms → /analytics/hr/people | WORKS |
| C2567 | assets-analytics | teamlead | (page) console errors | none | none | WORKS |
| C2568 | assets-analytics | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2569 | assets-analytics | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2570 | assets-analytics | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2571 | assets-analytics | teamlead | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2572 | assets-analytics | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2573 | assets-analytics | teamlead | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2574 | assets-analytics | teamlead | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2575 | assets-analytics | teamlead | a "People" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2576 | assets-analytics | teamlead | a "Attendance" | 00-design-inventory §Assets; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2577 | assets-analytics | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2578 | assets-analytics | teamlead | button[button] "Department" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2579 | assets-analytics | teamlead | button[button] "Employment type" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2580 | assets-analytics | teamlead | input "Search employee by name" | 00-design-inventory §Assets; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2581 | assets-analytics | teamlead | button[button] "Reset" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2582 | assets-analytics | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2583 | assets-analytics | teamlead | button[button] "Probation ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2584 | assets-analytics | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2585 | assets-analytics | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2586 | assets-analytics | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2587 | assets-analytics | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2588 | assets-analytics | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2589 | assets-analytics | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2590 | assets-register | teamlead | (page) load | 00-design-inventory §Assets register; < 3 s | 979 ms → /analytics/hr/people | WORKS |
| C2591 | assets-register | teamlead | (page) console errors | none | none | WORKS |
| C2592 | assets-register | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2593 | assets-register | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2594 | assets-register | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2595 | assets-register | teamlead | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2596 | assets-register | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2597 | assets-register | teamlead | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2598 | assets-register | teamlead | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2599 | assets-register | teamlead | a "People" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2600 | assets-register | teamlead | a "Attendance" | 00-design-inventory §Assets register | goes to /analytics/hr/attendance | WORKS |
| C2601 | assets-register | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2602 | assets-register | teamlead | button[button] "Department" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2603 | assets-register | teamlead | button[button] "Employment type" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2604 | assets-register | teamlead | input "Search employee by name" | 00-design-inventory §Assets register | loads data (1 calls) | WORKS |
| C2605 | assets-register | teamlead | button[button] "Reset" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2606 | assets-register | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2607 | assets-register | teamlead | button[button] "Probation ending —" | 00-design-inventory §Assets register | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2608 | assets-register | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets register | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2609 | assets-register | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2610 | assets-register | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2611 | assets-register | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2612 | assets-register | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets register | already the selected option; clicking it again keeps the view | WORKS |
| C2613 | assets-register | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2614 | assets-requests | teamlead | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 960 ms → /analytics/hr/people | WORKS |
| C2615 | assets-requests | teamlead | (page) console errors | none | none | WORKS |
| C2616 | assets-requests | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2617 | assets-requests | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2618 | assets-requests | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2619 | assets-requests | teamlead | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2620 | assets-requests | teamlead | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2621 | assets-requests | teamlead | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2622 | assets-requests | teamlead | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2623 | assets-requests | teamlead | a "People" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2624 | assets-requests | teamlead | a "Attendance" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /analytics/hr/attendance | WORKS |
| C2625 | assets-requests | teamlead | button[button] "This financial year Apr – Dec 2026" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2626 | assets-requests | teamlead | button[button] "Department" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2627 | assets-requests | teamlead | button[button] "Employment type" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2628 | assets-requests | teamlead | input "Search employee by name" | 00-design-inventory §Assets requests; owner list 8 Dec | loads data (1 calls) | WORKS |
| C2629 | assets-requests | teamlead | button[button] "Reset" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2630 | assets-requests | teamlead | button[button] "Last working days 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2631 | assets-requests | teamlead | button[button] "Probation ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No probation end date is stored. Probation length 6 months (to confirm)." | DISABLED-WITH-REASON |
| C2632 | assets-requests | teamlead | button[button] "Internships / contracts ending —" | 00-design-inventory §Assets requests; owner list 8 Dec | disabled: "No contract or internship end date is stored." | DISABLED-WITH-REASON |
| C2633 | assets-requests | teamlead | button[button] "Joining 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2634 | assets-requests | teamlead | button[button] "Birthdays 0" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2635 | assets-requests | teamlead | button[button] "Work anniversaries 1" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2636 | assets-requests | teamlead | button[button] "Joined, left or leaving 5" | 00-design-inventory §Assets requests; owner list 8 Dec | already the selected option; clicking it again keeps the view | WORKS |
| C2637 | assets-requests | teamlead | button[button] "Everyone 10" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2638 | my-assets | teamlead | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 932 ms → /my-assets | WORKS |
| C2639 | my-assets | teamlead | (page) console errors | none | none | WORKS |
| C2640 | my-assets | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2641 | my-assets | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2642 | my-assets | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2643 | my-assets | teamlead | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2644 | my-assets | teamlead | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2645 | my-assets | teamlead | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2646 | my-assets | teamlead | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2647 | my-assets | teamlead | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2648 | my-assets | teamlead | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2649 | my-assets | teamlead | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2650 | my-assets | teamlead | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2651 | my-assets | teamlead | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2652 | my-assets | teamlead | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2653 | my-assets | teamlead | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2654 | my-assets | teamlead | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2655 | my-assets | teamlead | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2656 | my-assets | teamlead | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2657 | my-assets-waiting | teamlead | (page) load | Block 7 item 8 (manager step); < 3 s | 890 ms → /my-assets?tab=waiting | WORKS |
| C2658 | my-assets-waiting | teamlead | (page) console errors | none | none | WORKS |
| C2659 | my-assets-waiting | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2660 | my-assets-waiting | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2661 | my-assets-waiting | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2662 | my-assets-waiting | teamlead | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2663 | my-assets-waiting | teamlead | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2664 | my-assets-waiting | teamlead | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2665 | my-assets-waiting | teamlead | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2666 | my-assets-waiting | teamlead | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2667 | my-assets-waiting | teamlead | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2668 | my-assets-waiting | teamlead | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2669 | my-assets-waiting | teamlead | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C2670 | asset-forms | teamlead | (page) load | owner list 8 Dec (#287 regression); < 3 s | 880 ms → /asset-forms | WORKS |
| C2671 | asset-forms | teamlead | (page) console errors | none | none | WORKS |
| C2672 | asset-forms | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2673 | asset-forms | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2674 | asset-forms | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2675 | asset-forms | teamlead | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2676 | asset-forms | teamlead | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2677 | asset-forms | teamlead | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2678 | asset-forms | teamlead | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2679 | dashboard | teamlead | (page) load | sidebar: owner Phase 2; < 3 s | 1277 ms → /dashboard | WORKS |
| C2680 | dashboard | teamlead | (page) console errors | none | none | WORKS |
| C2681 | dashboard | teamlead | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2682 | dashboard | teamlead | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2683 | dashboard | teamlead | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2684 | dashboard | teamlead | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2685 | dashboard | teamlead | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2686 | dashboard | teamlead | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2687 | dashboard | teamlead | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2688 | dashboard | teamlead | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2689 | dashboard | teamlead | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2690 | dashboard | teamlead | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2691 | dashboard | teamlead | button[button] "0 waiting for your approval" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2692 | dashboard | teamlead | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2693 | dashboard | teamlead | button[button] "3 waiting for your decision" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2694 | dashboard | teamlead | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2695 | dashboard | teamlead | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2696 | dashboard | teamlead | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2697 | dashboard | teamlead | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2698 | dashboard | teamlead | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2699 | dashboard | teamlead | button[button] "Filter attendance calendar by employee name" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2700 | dashboard | teamlead | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2701 | dashboard | teamlead | button[button] "Open leave analysis for Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2702 | dashboard | teamlead | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2703 | dashboard | teamlead | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2704 | dashboard | teamlead | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2705 | dashboard | teamlead | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2706 | dashboard | teamlead | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2707 | dashboard | teamlead | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2708 | dashboard | teamlead | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2709 | dashboard | teamlead | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2710 | dashboard | teamlead | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2711 | dashboard | teamlead | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2712 | dashboard | teamlead | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2713 | dashboard | teamlead | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2714 | dashboard | teamlead | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2715 | dashboard | teamlead | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2716 | dashboard | teamlead | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2717 | dashboard | teamlead | button[button] "2026-12-08: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2718 | dashboard | teamlead | button[button] "2026-12-09: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2719 | dashboard | teamlead | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2720 | dashboard | teamlead | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2721 | dashboard | teamlead | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2722 | dashboard | teamlead | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2723 | dashboard | teamlead | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2724 | dashboard | teamlead | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2725 | dashboard | teamlead | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2726 | dashboard | teamlead | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2727 | dashboard | teamlead | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2728 | dashboard | teamlead | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2729 | dashboard | teamlead | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2730 | dashboard | teamlead | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2731 | dashboard | teamlead | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2732 | dashboard | teamlead | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2733 | dashboard | teamlead | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2734 | dashboard | teamlead | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2735 | dashboard | teamlead | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2736 | dashboard | teamlead | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2737 | dashboard | teamlead | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2738 | dashboard | teamlead | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2739 | dashboard | teamlead | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2740 | dashboard | teamlead | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2741 | dashboard | teamlead | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2742 | dashboard | teamlead | button[button] "Total present days: 6. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2743 | dashboard | teamlead | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2744 | dashboard | teamlead | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2745 | dashboard | teamlead | button[button] "Show KPIs" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2746 | dashboard | teamlead | button[button] "What colours mean" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2747 | dashboard | teamlead | button[button] "TD Taylor Demo · Engineering ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2748 | dashboard | teamlead | button[button] "Month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2749 | dashboard | teamlead | button[button] "TIME Any time ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2750 | dashboard | teamlead | button[button] "COLOURS All ▾" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2751 | dashboard | teamlead | button[button] "All days" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2752 | dashboard | teamlead | button[button] "1–15" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2753 | dashboard | teamlead | button[button] "16–31" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2754 | dashboard | teamlead | button[button] "1 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2755 | dashboard | teamlead | button[button] "2 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2756 | dashboard | teamlead | button[button] "3 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2757 | dashboard | teamlead | button[button] "4 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2758 | dashboard | teamlead | button[button] "5 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2759 | dashboard | teamlead | button[button] "6 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2760 | dashboard | teamlead | button[button] "7 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2761 | dashboard | teamlead | button[button] "8 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2762 | dashboard | teamlead | button[button] "9 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2763 | dashboard | teamlead | button[button] "10 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2764 | dashboard | teamlead | button[button] "11 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2765 | dashboard | teamlead | button[button] "12 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2766 | dashboard | teamlead | button[button] "13 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2767 | dashboard | teamlead | button[button] "14 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2768 | dashboard | teamlead | button[button] "15 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2769 | dashboard | teamlead | button[button] "16 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2770 | dashboard | teamlead | button[button] "17 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2771 | dashboard | teamlead | button[button] "18 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2772 | dashboard | teamlead | button[button] "19 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2773 | dashboard | teamlead | button[button] "20 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2774 | dashboard | teamlead | button[button] "21 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2775 | dashboard | teamlead | button[button] "22 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2776 | dashboard | teamlead | button[button] "23 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2777 | dashboard | teamlead | button[button] "24 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2778 | dashboard | teamlead | button[button] "25 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2779 | dashboard | teamlead | button[button] "26 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2780 | dashboard | teamlead | button[button] "27 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2781 | dashboard | teamlead | button[button] "28 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2782 | dashboard | teamlead | button[button] "29 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2783 | dashboard | teamlead | button[button] "30 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2784 | dashboard | teamlead | button[button] "31 December 2026" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2785 | dashboard | teamlead | button[button] "Tue 1 Dec 9:58 AM – 7:04 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2786 | dashboard | teamlead | button[button] "Wed 2 Dec 9:34 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2787 | dashboard | teamlead | button[button] "Thu 3 Dec 9:19 AM – 6:22 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2788 | dashboard | teamlead | button[button] "Fri 4 Dec 9:31 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2789 | dashboard | teamlead | button[button] "Sat 5 Dec 9:11 AM – 6:57 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2790 | dashboard | teamlead | button[button] "Sun 6 Dec weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2791 | dashboard | teamlead | button[button] "Mon 7 Dec 9:21 AM – 7:21 PM" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2792 | dashboard | teamlead | button[button] "Tue 8 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2793 | dashboard | teamlead | button[button] "Wed 9 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2794 | dashboard | teamlead | button[button] "Thu 10 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2795 | dashboard | teamlead | button[button] "Fri 11 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2796 | dashboard | teamlead | button[button] "Sat 12 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2797 | dashboard | teamlead | button[button] "Sun 13 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2798 | dashboard | teamlead | button[button] "Mon 14 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2799 | dashboard | teamlead | button[button] "Tue 15 Dec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2800 | people | employee | (page) load | 00-design-inventory §People; < 3 s | 867 ms → /analytics/hr/people (access message shown) | WORKS |
| C2801 | people | employee | (page) console errors | none | none | WORKS |
| C2802 | people | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2803 | people | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2804 | people | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2805 | people | employee | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2806 | people | employee | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2807 | people | employee | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2808 | people | employee | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2809 | att-analytics | employee | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 884 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C2810 | att-analytics | employee | (page) console errors | none | none | WORKS |
| C2811 | att-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2812 | att-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2813 | att-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2814 | att-analytics | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2815 | att-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2816 | att-analytics | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2817 | att-analytics | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2818 | att-daily | employee | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 872 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C2819 | att-daily | employee | (page) console errors | none | none | WORKS |
| C2820 | att-daily | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2821 | att-daily | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2822 | att-daily | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2823 | att-daily | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C2824 | att-daily | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2825 | att-daily | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C2826 | att-daily | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C2827 | att-requests | employee | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 928 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C2828 | att-requests | employee | (page) console errors | none | none | WORKS |
| C2829 | att-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2830 | att-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2831 | att-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2832 | att-requests | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C2833 | att-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2834 | att-requests | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C2835 | att-requests | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C2836 | att-monthly | employee | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 876 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C2837 | att-monthly | employee | (page) console errors | none | none | WORKS |
| C2838 | att-monthly | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2839 | att-monthly | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2840 | att-monthly | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2841 | att-monthly | employee | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C2842 | att-monthly | employee | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2843 | att-monthly | employee | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C2844 | att-monthly | employee | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C2845 | assets-analytics | employee | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 882 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C2846 | assets-analytics | employee | (page) console errors | none | none | WORKS |
| C2847 | assets-analytics | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2848 | assets-analytics | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2849 | assets-analytics | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2850 | assets-analytics | employee | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C2851 | assets-analytics | employee | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2852 | assets-analytics | employee | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C2853 | assets-analytics | employee | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C2854 | assets-register | employee | (page) load | 00-design-inventory §Assets register; < 3 s | 899 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C2855 | assets-register | employee | (page) console errors | none | none | WORKS |
| C2856 | assets-register | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2857 | assets-register | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2858 | assets-register | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2859 | assets-register | employee | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C2860 | assets-register | employee | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2861 | assets-register | employee | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C2862 | assets-register | employee | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C2863 | assets-requests | employee | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 880 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C2864 | assets-requests | employee | (page) console errors | none | none | WORKS |
| C2865 | assets-requests | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2866 | assets-requests | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2867 | assets-requests | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2868 | assets-requests | employee | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C2869 | assets-requests | employee | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2870 | assets-requests | employee | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C2871 | assets-requests | employee | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C2872 | my-assets | employee | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 906 ms → /my-assets | WORKS |
| C2873 | my-assets | employee | (page) console errors | none | none | WORKS |
| C2874 | my-assets | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2875 | my-assets | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2876 | my-assets | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2877 | my-assets | employee | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C2878 | my-assets | employee | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2879 | my-assets | employee | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C2880 | my-assets | employee | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2881 | my-assets | employee | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2882 | my-assets | employee | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2883 | my-assets | employee | button[button] "My requests" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2884 | my-assets | employee | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2885 | my-assets | employee | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2886 | my-assets | employee | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2887 | my-assets | employee | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2888 | my-assets | employee | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2889 | my-assets | employee | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C2890 | my-assets | employee | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C2891 | my-assets-waiting | employee | (page) load | Block 7 item 8 (manager step); < 3 s | 889 ms → /my-assets?tab=waiting | WORKS |
| C2892 | my-assets-waiting | employee | (page) console errors | none | none | WORKS |
| C2893 | my-assets-waiting | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2894 | my-assets-waiting | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2895 | my-assets-waiting | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2896 | my-assets-waiting | employee | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C2897 | my-assets-waiting | employee | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2898 | my-assets-waiting | employee | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C2899 | my-assets-waiting | employee | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2900 | my-assets-waiting | employee | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2901 | my-assets-waiting | employee | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2902 | my-assets-waiting | employee | button[button] "My requests" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C2903 | my-assets-waiting | employee | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C2904 | asset-forms | employee | (page) load | owner list 8 Dec (#287 regression); < 3 s | 873 ms → /asset-forms | WORKS |
| C2905 | asset-forms | employee | (page) console errors | none | none | WORKS |
| C2906 | asset-forms | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2907 | asset-forms | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2908 | asset-forms | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2909 | asset-forms | employee | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C2910 | asset-forms | employee | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2911 | asset-forms | employee | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C2912 | asset-forms | employee | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C2913 | asset-forms | employee | a "Asset issuance form (single asset) AF-20261126-AC6271 · DK-05 · Sent 26 Nov 2026" | owner list 8 Dec (#287 regression) | goes to /asset-forms/cc1f092ff74c536ccc2c6e417 | WORKS |
| C2914 | dashboard | employee | (page) load | sidebar: owner Phase 2; < 3 s | 1228 ms → /dashboard | WORKS |
| C2915 | dashboard | employee | (page) console errors | none | none | WORKS |
| C2916 | dashboard | employee | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2917 | dashboard | employee | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2918 | dashboard | employee | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2919 | dashboard | employee | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2920 | dashboard | employee | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2921 | dashboard | employee | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2922 | dashboard | employee | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2923 | dashboard | employee | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2924 | dashboard | employee | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2925 | dashboard | employee | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2926 | dashboard | employee | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2927 | dashboard | employee | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2928 | dashboard | employee | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2929 | dashboard | employee | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2930 | dashboard | employee | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2931 | dashboard | employee | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2932 | dashboard | employee | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2933 | dashboard | employee | button[button] "Open leave analysis for Emery Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2934 | dashboard | employee | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2935 | dashboard | employee | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2936 | dashboard | employee | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2937 | dashboard | employee | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2938 | dashboard | employee | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2939 | dashboard | employee | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2940 | dashboard | employee | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2941 | dashboard | employee | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2942 | dashboard | employee | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2943 | dashboard | employee | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2944 | dashboard | employee | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2945 | dashboard | employee | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2946 | dashboard | employee | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2947 | dashboard | employee | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2948 | dashboard | employee | button[button] "2026-12-07: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2949 | dashboard | employee | button[button] "2026-12-08: Leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2950 | dashboard | employee | button[button] "2026-12-09: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2951 | dashboard | employee | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2952 | dashboard | employee | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2953 | dashboard | employee | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2954 | dashboard | employee | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2955 | dashboard | employee | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2956 | dashboard | employee | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2957 | dashboard | employee | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2958 | dashboard | employee | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2959 | dashboard | employee | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2960 | dashboard | employee | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2961 | dashboard | employee | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2962 | dashboard | employee | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2963 | dashboard | employee | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2964 | dashboard | employee | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2965 | dashboard | employee | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2966 | dashboard | employee | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2967 | dashboard | employee | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2968 | dashboard | employee | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2969 | dashboard | employee | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2970 | dashboard | employee | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2971 | dashboard | employee | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2972 | dashboard | employee | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2973 | dashboard | employee | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2974 | dashboard | employee | button[button] "Total present days: 5. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2975 | dashboard | employee | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C2976 | dashboard | employee | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C2977 | people | intern | (page) load | 00-design-inventory §People; < 3 s | 879 ms → /analytics/hr/people (access message shown) | WORKS |
| C2978 | people | intern | (page) console errors | none | none | WORKS |
| C2979 | people | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2980 | people | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2981 | people | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2982 | people | intern | a "Go to dashboard" | 00-design-inventory §People | goes to /dashboard | WORKS |
| C2983 | people | intern | button "Search… Ctrl K" | 00-design-inventory §People | opens a dialog | WORKS |
| C2984 | people | intern | button[button] "Quick access" | 00-design-inventory §People | opens a dialog | WORKS |
| C2985 | people | intern | button "Notifications and achievements" | 00-design-inventory §People | updates the page | WORKS |
| C2986 | att-analytics | intern | (page) load | 00-design-inventory §Attendance view 1; < 3 s | 890 ms → /analytics/hr/attendance#analytics (access message shown) | WORKS |
| C2987 | att-analytics | intern | (page) console errors | none | none | WORKS |
| C2988 | att-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2989 | att-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2990 | att-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C2991 | att-analytics | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 1 | goes to /dashboard | WORKS |
| C2992 | att-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2993 | att-analytics | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 1 | opens a dialog | WORKS |
| C2994 | att-analytics | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 1 | updates the page | WORKS |
| C2995 | att-daily | intern | (page) load | 00-design-inventory §Attendance view 2; < 3 s | 875 ms → /analytics/hr/attendance#daily (access message shown) | WORKS |
| C2996 | att-daily | intern | (page) console errors | none | none | WORKS |
| C2997 | att-daily | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C2998 | att-daily | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C2999 | att-daily | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3000 | att-daily | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 2 | goes to /dashboard | WORKS |
| C3001 | att-daily | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C3002 | att-daily | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 2 | opens a dialog | WORKS |
| C3003 | att-daily | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 2 | updates the page | WORKS |
| C3004 | att-requests | intern | (page) load | 00-design-inventory §Attendance view 3; < 3 s | 879 ms → /analytics/hr/attendance#requests (access message shown) | WORKS |
| C3005 | att-requests | intern | (page) console errors | none | none | WORKS |
| C3006 | att-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3007 | att-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3008 | att-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3009 | att-requests | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 3 | goes to /dashboard | WORKS |
| C3010 | att-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C3011 | att-requests | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 3 | opens a dialog | WORKS |
| C3012 | att-requests | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 3 | updates the page | WORKS |
| C3013 | att-monthly | intern | (page) load | 00-design-inventory §Attendance view 4; < 3 s | 895 ms → /analytics/hr/attendance#monthly (access message shown) | WORKS |
| C3014 | att-monthly | intern | (page) console errors | none | none | WORKS |
| C3015 | att-monthly | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3016 | att-monthly | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3017 | att-monthly | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3018 | att-monthly | intern | a "Go to dashboard" | 00-design-inventory §Attendance view 4 | goes to /dashboard | WORKS |
| C3019 | att-monthly | intern | button "Search… Ctrl K" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3020 | att-monthly | intern | button[button] "Quick access" | 00-design-inventory §Attendance view 4 | opens a dialog | WORKS |
| C3021 | att-monthly | intern | button "Notifications and achievements" | 00-design-inventory §Attendance view 4 | updates the page | WORKS |
| C3022 | assets-analytics | intern | (page) load | 00-design-inventory §Assets; owner list 8 Dec; < 3 s | 886 ms → /analytics/hr/assets#analytics (access message shown) | WORKS |
| C3023 | assets-analytics | intern | (page) console errors | none | none | WORKS |
| C3024 | assets-analytics | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3025 | assets-analytics | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3026 | assets-analytics | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3027 | assets-analytics | intern | a "Go to dashboard" | 00-design-inventory §Assets; owner list 8 Dec | goes to /dashboard | WORKS |
| C3028 | assets-analytics | intern | button "Search… Ctrl K" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C3029 | assets-analytics | intern | button[button] "Quick access" | 00-design-inventory §Assets; owner list 8 Dec | opens a dialog | WORKS |
| C3030 | assets-analytics | intern | button "Notifications and achievements" | 00-design-inventory §Assets; owner list 8 Dec | updates the page | WORKS |
| C3031 | assets-register | intern | (page) load | 00-design-inventory §Assets register; < 3 s | 871 ms → /analytics/hr/assets#register (access message shown) | WORKS |
| C3032 | assets-register | intern | (page) console errors | none | none | WORKS |
| C3033 | assets-register | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3034 | assets-register | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3035 | assets-register | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3036 | assets-register | intern | a "Go to dashboard" | 00-design-inventory §Assets register | goes to /dashboard | WORKS |
| C3037 | assets-register | intern | button "Search… Ctrl K" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C3038 | assets-register | intern | button[button] "Quick access" | 00-design-inventory §Assets register | opens a dialog | WORKS |
| C3039 | assets-register | intern | button "Notifications and achievements" | 00-design-inventory §Assets register | updates the page | WORKS |
| C3040 | assets-requests | intern | (page) load | 00-design-inventory §Assets requests; owner list 8 Dec; < 3 s | 884 ms → /analytics/hr/assets#requests (access message shown) | WORKS |
| C3041 | assets-requests | intern | (page) console errors | none | none | WORKS |
| C3042 | assets-requests | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3043 | assets-requests | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3044 | assets-requests | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3045 | assets-requests | intern | a "Go to dashboard" | 00-design-inventory §Assets requests; owner list 8 Dec | goes to /dashboard | WORKS |
| C3046 | assets-requests | intern | button "Search… Ctrl K" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C3047 | assets-requests | intern | button[button] "Quick access" | 00-design-inventory §Assets requests; owner list 8 Dec | opens a dialog | WORKS |
| C3048 | assets-requests | intern | button "Notifications and achievements" | 00-design-inventory §Assets requests; owner list 8 Dec | updates the page | WORKS |
| C3049 | my-assets | intern | (page) load | my-assets-employee.html; Block 7 item 5; < 3 s | 879 ms → /my-assets | WORKS |
| C3050 | my-assets | intern | (page) console errors | none | none | WORKS |
| C3051 | my-assets | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3052 | my-assets | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3053 | my-assets | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3054 | my-assets | intern | a "Go to dashboard" | my-assets-employee.html; Block 7 item 5 | goes to /dashboard | WORKS |
| C3055 | my-assets | intern | button "Search… Ctrl K" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C3056 | my-assets | intern | button[button] "Quick access" | my-assets-employee.html; Block 7 item 5 | opens a dialog | WORKS |
| C3057 | my-assets | intern | button "Notifications and achievements" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3058 | my-assets | intern | button[button] "Raise a request" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3059 | my-assets | intern | button[button] "What I have" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3060 | my-assets | intern | button[button] "My requests 1" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3061 | my-assets | intern | button[button] "New item Ask for something you don’t have yet" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3062 | my-assets | intern | button[button] "Replacement Swap an item that is old, slow or worn out" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3063 | my-assets | intern | button[button] "Repair or damage Something is broken or not working" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3064 | my-assets | intern | button[button] "Return Hand an item back to HR" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3065 | my-assets | intern | button[button] "Give to a colleague Pass an item to someone else" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3066 | my-assets | intern | button[button] "Lost or stolen Report an item you can’t find" | my-assets-employee.html; Block 7 item 5 | updates the page | WORKS |
| C3067 | my-assets | intern | button[button] "Next" | my-assets-employee.html; Block 7 item 5 | disabled: "Pick what you need first" | DISABLED-WITH-REASON |
| C3068 | my-assets-waiting | intern | (page) load | Block 7 item 8 (manager step); < 3 s | 884 ms → /my-assets?tab=waiting | WORKS |
| C3069 | my-assets-waiting | intern | (page) console errors | none | none | WORKS |
| C3070 | my-assets-waiting | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3071 | my-assets-waiting | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3072 | my-assets-waiting | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3073 | my-assets-waiting | intern | a "Go to dashboard" | Block 7 item 8 (manager step) | goes to /dashboard | WORKS |
| C3074 | my-assets-waiting | intern | button "Search… Ctrl K" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C3075 | my-assets-waiting | intern | button[button] "Quick access" | Block 7 item 8 (manager step) | opens a dialog | WORKS |
| C3076 | my-assets-waiting | intern | button "Notifications and achievements" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3077 | my-assets-waiting | intern | button[button] "Raise a request" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3078 | my-assets-waiting | intern | button[button] "What I have" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3079 | my-assets-waiting | intern | button[button] "My requests 1" | Block 7 item 8 (manager step) | updates the page | WORKS |
| C3080 | my-assets-waiting | intern | button[button] "Waiting for you 0" | Block 7 item 8 (manager step) | already the selected option; clicking it again keeps the view | WORKS |
| C3081 | asset-forms | intern | (page) load | owner list 8 Dec (#287 regression); < 3 s | 879 ms → /asset-forms | WORKS |
| C3082 | asset-forms | intern | (page) console errors | none | none | WORKS |
| C3083 | asset-forms | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3084 | asset-forms | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3085 | asset-forms | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3086 | asset-forms | intern | a "Go to dashboard" | owner list 8 Dec (#287 regression) | goes to /dashboard | WORKS |
| C3087 | asset-forms | intern | button "Search… Ctrl K" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C3088 | asset-forms | intern | button[button] "Quick access" | owner list 8 Dec (#287 regression) | opens a dialog | WORKS |
| C3089 | asset-forms | intern | button "Notifications and achievements" | owner list 8 Dec (#287 regression) | updates the page | WORKS |
| C3090 | dashboard | intern | (page) load | sidebar: owner Phase 2; < 3 s | 1235 ms → /dashboard | WORKS |
| C3091 | dashboard | intern | (page) console errors | none | none | WORKS |
| C3092 | dashboard | intern | (page) failed API calls | none (expected 403/404 for roles without access are listed) | none | WORKS |
| C3093 | dashboard | intern | (page) sideways scroll 1680/1280/1024/820/390 | none | none | WORKS |
| C3094 | dashboard | intern | (page) keyboard reachable | every enabled control focusable | all focusable | WORKS |
| C3095 | dashboard | intern | a "Go to dashboard" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3096 | dashboard | intern | button "Search… Ctrl K" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3097 | dashboard | intern | button[button] "Quick access" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3098 | dashboard | intern | button "Notifications and achievements" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3099 | dashboard | intern | button "Start Work" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3100 | dashboard | intern | button[button] "0 assigned to you" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3101 | dashboard | intern | button[button] "0 your submitted work" | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3102 | dashboard | intern | button[button] "0 projects you belong to" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3103 | dashboard | intern | button[button] "Weekly achievement Harper Sample leads ticket completions this week 1 ticket com" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3104 | dashboard | intern | button[button] "Weekly achievement Uday Dummy has the highest recorded hours this week 9h 6m rec" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3105 | dashboard | intern | button[button] "Birthday reminder Aditya Test's birthday is coming up Saturday, 12 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3106 | dashboard | intern | button[button] "Birthday reminder Bhavna Test's birthday is coming up Sunday, 13 December" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3107 | dashboard | intern | button[button] "Browse all updates" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3108 | dashboard | intern | button[button] "Choose attendance month" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3109 | dashboard | intern | button[button] "Open leave analysis for Indra Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3110 | dashboard | intern | button[button] "Present" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3111 | dashboard | intern | button[button] "Late / Short hours" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3112 | dashboard | intern | button[button] "Absent / leave" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3113 | dashboard | intern | button[button] "Half day" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3114 | dashboard | intern | button[button] "Regularized" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3115 | dashboard | intern | button[button] "Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3116 | dashboard | intern | button[button] "Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3117 | dashboard | intern | button[button] "Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3118 | dashboard | intern | button[button] "2026-12-01: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3119 | dashboard | intern | button[button] "2026-12-02: Present · needs review · Birthday: Riya Sample" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3120 | dashboard | intern | button[button] "2026-12-03: Present · needs review · Birthday: Sam Example" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3121 | dashboard | intern | button[button] "2026-12-04: Present · needs review · Birthday: Taylor Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3122 | dashboard | intern | button[button] "2026-12-05: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3123 | dashboard | intern | button[button] "2026-12-06: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3124 | dashboard | intern | button[button] "2026-12-07: Present · needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3125 | dashboard | intern | button[button] "2026-12-08: Needs review" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3126 | dashboard | intern | button[button] "2026-12-09: no attendance result" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3127 | dashboard | intern | button[button] "2026-12-10: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3128 | dashboard | intern | button[button] "2026-12-11: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3129 | dashboard | intern | button[button] "2026-12-12: Weekly off · Birthday: Aditya Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3130 | dashboard | intern | button[button] "2026-12-13: Weekly off · Birthday: Bhavna Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3131 | dashboard | intern | button[button] "2026-12-14: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3132 | dashboard | intern | button[button] "2026-12-15: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3133 | dashboard | intern | button[button] "2026-12-16: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3134 | dashboard | intern | button[button] "2026-12-17: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3135 | dashboard | intern | button[button] "2026-12-18: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3136 | dashboard | intern | button[button] "2026-12-19: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3137 | dashboard | intern | button[button] "2026-12-20: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3138 | dashboard | intern | button[button] "2026-12-21: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3139 | dashboard | intern | button[button] "2026-12-22: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3140 | dashboard | intern | button[button] "2026-12-23: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3141 | dashboard | intern | button[button] "2026-12-24: future working day, apply leave available · Birthday: Morgan Demo" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3142 | dashboard | intern | button[button] "2026-12-25: Holiday" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3143 | dashboard | intern | button[button] "2026-12-26: Weekly off" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3144 | dashboard | intern | button[button] "2026-12-27: Weekly off · Birthday: Pranav Test" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3145 | dashboard | intern | button[button] "2026-12-28: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3146 | dashboard | intern | button[button] "2026-12-29: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3147 | dashboard | intern | button[button] "2026-12-30: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3148 | dashboard | intern | button[button] "2026-12-31: future working day, apply leave available" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3149 | dashboard | intern | button[button] "Total late marks: 0. December 2026 · Click to view days. Highlight contributing " | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3150 | dashboard | intern | button[button] "Total present days: 7. December 2026 · Click to view days. Highlight contributin" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3151 | dashboard | intern | button[button] "Less working hours: 0. Below required hours · December 2026. Highlight contribut" | sidebar: owner Phase 2 | enabled (external link or not probed) | WORKS |
| C3152 | dashboard | intern | button[button] "Total absent days: 0. No punch-in, no approved leave · December 2026. Highlight " | sidebar: owner Phase 2 | enabled; changes data, not clicked by the audit (covered by unit tests) | WORKS |
| C3153 | sidebar | super | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · ADMIN · Users & Roles · Departments · Settings · SE Sam Example Super Admin | WORKS |
| C3154 | redirects | super | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3155 | redirects | super | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3156 | redirects | super | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3157 | redirects | super | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3158 | redirects | super | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C3159 | redirects | super | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3160 | redirects | super | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3161 | redirects | super | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3162 | sidebar | admin | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · ADMIN · Users & Roles · Departments · Settings · AE Alex Example Admin | WORKS |
| C3163 | redirects | admin | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3164 | redirects | admin | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3165 | redirects | admin | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3166 | redirects | admin | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3167 | redirects | admin | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C3168 | redirects | admin | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3169 | redirects | admin | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3170 | redirects | admin | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3171 | sidebar | hr | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Assets · Settings · HS Harper Sample Employee | WORKS |
| C3172 | redirects | hr | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3173 | redirects | hr | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3174 | redirects | hr | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3175 | redirects | hr | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3176 | redirects | hr | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/assets#register (Assets) | WORKS |
| C3177 | redirects | hr | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3178 | redirects | hr | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3179 | redirects | hr | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3180 | sidebar | manager | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · Departments · MY WORK · My Attendance · Leave · ANALYTICS · HR Management · People · Attendance · Settings · MD Morgan Demo Manager | WORKS |
| C3181 | redirects | manager | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3182 | redirects | manager | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3183 | redirects | manager | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3184 | redirects | manager | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3185 | redirects | manager | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3186 | redirects | manager | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3187 | redirects | manager | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3188 | redirects | manager | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3189 | sidebar | teamlead | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · ANALYTICS · HR Management · People · Attendance · Settings · TD Taylor Demo Team Lead | WORKS |
| C3190 | redirects | teamlead | /insights | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3191 | redirects | teamlead | /team | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3192 | redirects | teamlead | /analytics | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3193 | redirects | teamlead | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /analytics/hr/attendance (Attendance) | WORKS |
| C3194 | redirects | teamlead | /assets | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3195 | redirects | teamlead | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3196 | redirects | teamlead | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3197 | redirects | teamlead | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr/people (People) | WORKS |
| C3198 | sidebar | employee | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · Settings · ET Emery Test Employee | WORKS |
| C3199 | redirects | employee | /insights | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Emery) | WORKS |
| C3200 | redirects | employee | /team | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Emery) | WORKS |
| C3201 | redirects | employee | /analytics | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Emery) | WORKS |
| C3202 | redirects | employee | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Emery) | WORKS |
| C3203 | redirects | employee | /assets | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Emery) | WORKS |
| C3204 | redirects | employee | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3205 | redirects | employee | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3206 | redirects | employee | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
| C3207 | sidebar | intern | items | owner Phase 2 groups | Tuck sidebar · MAIN · Home · Tickets · Kanban Board · Projects · MY WORK · My Attendance · Leave · My assets · Settings · IT Indra Test Intern | WORKS |
| C3208 | redirects | intern | /insights | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Indra) | WORKS |
| C3209 | redirects | intern | /team | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Indra) | WORKS |
| C3210 | redirects | intern | /analytics | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Indra) | WORKS |
| C3211 | redirects | intern | /attendance/admin | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Indra) | WORKS |
| C3212 | redirects | intern | /assets | retired pages redirect when switches on; Leave never retired | → /dashboard (Good night, Indra) | WORKS |
| C3213 | redirects | intern | /asset-forms | retired pages redirect when switches on; Leave never retired | → /asset-forms (ASSET FORMS) | WORKS |
| C3214 | redirects | intern | /leave | retired pages redirect when switches on; Leave never retired | → /leave (Leave) | WORKS |
| C3215 | redirects | intern | /analytics/hr | retired pages redirect when switches on; Leave never retired | → /analytics/hr (HR Management) | WORKS |
