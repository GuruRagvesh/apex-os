# HR Management: staging checklist

For the owner, on staging, before anything goes to production. Written 7 Dec 2026
against staging 1887a09e (#275 merged; #259 migration applied).

Each step has the expected result. If a result differs, stop, note the step number
and the role, and take a screenshot. Use only staging accounts. Do not paste real
employee data into tickets or chats.

Switch names (Settings → Feature switches, super admin only; each change asks for a reason):

| Switch | Key | For this checklist |
|---|---|---|
| HR Management (main switch) | `analytics.hrManagement` | on |
| HR Management · People | `analytics.hrManagement.people` | on |
| HR Management · Attendance | `analytics.hrManagement.attendance` | on |
| HR Management · Assets | `analytics.hrManagement.assets` | **off** (Block 7) |
| My assets | `selfService.myAssets` | **off** (Block 7) |

You need four staging accounts: super admin, HR (any role with the HR flag), a
manager or team lead with at least two direct reports, and an employee.

---

## A. Before switching on (switches all off)

The Attendance Console redirects to HR Attendance once the main switch is on, so its
download has to be taken first.

| # | Who | Step | Expected |
|---|---|---|---|
| A1 | Super admin | Open Settings → Feature switches. | Five switches, all off. |
| A2 | Super admin | Sidebar. | My Team, Analytics, Attendance Console, Inventory Management and Insights are there. No HR Management. |
| A3 | Super admin | Attendance Console (`/attendance/admin`) → Monthly register → month **November 2026**, no department filter → **Download ▾ → Download Excel (.xlsx)**. Save it as `console-nov-2026.xlsx`. | A workbook downloads. Note the number of people in its Monthly Summary sheet. |
| A4 | Super admin | In the top bar, check the department filter. | "All departments". If a department is selected, clear it and redo A3. |

## B. Switch on

| # | Who | Step | Expected |
|---|---|---|---|
| B1 | Super admin | Feature switches → turn on **HR Management**, then **HR Management · People**, then **HR Management · Attendance**. Reason: "Staging checklist 7 Dec". | Each shows a "turned on" message. Assets and My assets stay off. |
| B2 | Super admin | Reload the page. | Sidebar has **HR Management**. My Team, Analytics, Attendance Console and Insights are gone. **Inventory Management is still there** (it retires only when Assets is on too). |

## C. Super admin

| # | Step | Expected |
|---|---|---|
| C1 | Sign out and in. Browser dev tools → Application → Local storage → `apex-auth`. | No salary, bank, PAN, Aadhaar, phone, date of birth or address fields. |
| C2 | Open `/team`. | Lands on HR Management → People. |
| C3 | Open `/attendance/admin?tab=reviews`. | Lands on HR Management → Attendance → Requests. |
| C4 | Open `/insights` and `/analytics`. | Lands on HR Management. |
| C5 | Open `/assets`. | Inventory Management opens as before (not redirected). |
| C6 | HR Management → People. | The list loads; the count matches everyone except system accounts and the Testing department. |
| C7 | HR Management → Attendance → Analytics, a 12-month range (for example Dec 2025 – Nov 2026). | Loads in a few seconds. A range longer than 12 months is refused ("the range can be at most 12 months"). |
| C8 | Attendance → Daily register, today. | Today's rows load; the download gives an Excel file. |
| C9 | Attendance → Requests. Use the "Request for" day filter and the sort. | Both change the list. Approve one synthetic correction on an official day: it succeeds. Approve one on a non-official day: refused with a plain message (409), nothing changes. |
| C10 | Attendance → Monthly register → **November 2026**, no filters → **Download for people shown**. Save as `hr-nov-2026.xlsx`. | A workbook downloads. |
| C11 | Compare `hr-nov-2026.xlsx` with `console-nov-2026.xlsx` (A3), Monthly Summary sheet. | Same people (HR leaves out system accounts and the Testing department; the Console list may have those extra rows). For every person in both: every column identical. Any other difference is a failure: note the person's employee ID only, not their name. |
| C12 | Needs attention panel on Attendance. | Lines with 0 are hidden. Nothing is red unless a threshold you set is crossed. |

## D. HR (not admin)

| # | Step | Expected |
|---|---|---|
| D1 | Sign in. Sidebar. | HR Management is there; the retired pages are gone. |
| D2 | People and Attendance. | Same data as the super admin saw (company-wide). |
| D3 | Inventory Management → Issue, Return, Repair on a synthetic asset. | Each works. |
| D4 | Settings. | No Feature switches section. |

## E. Manager or team lead

| # | Step | Expected |
|---|---|---|
| E1 | Sign in. HR Management → People. | Only the people Org hierarchy puts under them, not the whole company. |
| E2 | Attendance → Daily register and Monthly register. | Only their team. "Download for people shown" contains only those people. |
| E3 | Requests. | Only their team's requests. |
| E4 | No Assets tab. | Correct: Assets is company-only for now. |

## F. Employee or intern

| # | Step | Expected |
|---|---|---|
| F1 | Sign in. Sidebar. | No HR Management. |
| F2 | Open `/insights`. | Lands on Home (`/dashboard`). |
| F3 | My attendance. | Unchanged from before the switch: same days, same totals. |
| F4 | Open `/analytics/hr/people` directly. | No HR data shows: the tab endpoints answer 404 to people without HR scope. |
| F5 | An asset form link from an email (`/asset-forms/...`), if one exists. | Still opens (self-service, never redirected). |

## G. Memory after #275 (super admin, Render dashboard)

| # | Step | Expected |
|---|---|---|
| G1 | Render → staging backend → Metrics → Memory, last 24 h. | Idle lower than the ~280 MB before #275. Note the value. |
| G2 | Run C7 (12 months) twice in a row, then watch Memory. | Peak stays under 512 MB, no restart. If out-of-memory restarts continue, move staging to the 2 GB instance. |

## H. Switch-off rollback

| # | Who | Step | Expected |
|---|---|---|---|
| H1 | Super admin | Feature switches → turn **HR Management** off. Reason: "Rollback test". | "turned off" message. |
| H2 | Super admin | Reload. | Sidebar is back to A2: My Team, Analytics, Attendance Console, Inventory Management, Insights; no HR Management. |
| H3 | Super admin | Open `/attendance/admin`. | The Console opens (no redirect). |
| H4 | Manager, employee | Reload. | Same as before step B. |
| H5 | Super admin | Turn **HR Management** on again if the checklist passed. | Back to B2. |

Turning the main switch off is instant, audited and needs no deploy. The People and
Attendance switches can stay on while the main switch is off; nothing shows.
