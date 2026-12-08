# Spec vs built: People (PR 1) and Attendance (#255)

**Source.** The 7 specs (`docs/hr-management/specs/`) do not exist anywhere I can reach:
- not in the repo or on any branch;
- not on GitHub (both repos);
- not in any checkout under `C:\src`;
- not in the design pack.

This table is therefore built against the only written rules there are: `docs/design/hr-management/hr-management-design-guide.md` (v1.1), now committed with the three designs (d90d9092). The designs themselves match the copies I audited byte for byte (People `de822d8f…`, Attendance `c6b9ba0d…`), so the earlier pixel audits stand. When the 7 specs are committed, this table gets re-run against them.

**Match:** ✅ match · ⚠️ partial · ❌ conflict · ↔ allowed difference (owner decision).

| # | Rule | Spec says | We built | Match | Fix |
|---|---|---|---|---|---|
| **Terms and writing** ||||||
| 1 | Plain labels | "Headcount", "Net change"; no jargon | Same labels as the designs. Attendance terms (Paid leave, Unpaid leave, No-show) carry a tooltip definition | ✅ | — |
| 2 | Dates | "28 Nov", "Apr – Nov 2026"; FY April–March; Asia/Kolkata | Same formats; FY from the company setting; Asia/Kolkata on the server | ✅ | — |
| 3 | Empty value | "—", never an invented number | "—" everywhere. Payable days on the Monthly register show "—" (no payroll) | ✅ | — |
| 4 | Every rate shows its count | "14% · 5 left" | People KPIs and Attendance KPIs show the count line | ✅ | — |
| 5 | Footnote | One line: data source and rules | People ✅. Attendance: "Decisions, transfers and the monthly report download use the Attendance Console's existing actions, unchanged. Click a name to open that person's day or month." No "stays in the Console" | ✅ | Fixed in aa5f94a8 |
| **Formulas** ||||||
| 6 | Headcount | People on the last day of the dates, interns included | Same (`hr-people.compute.ts`) | ✅ | — |
| 7 | Employment mix | Parts add up to headcount; notice taken out of full time | Same | ✅ | — |
| 8 | Attrition | Leavers ÷ average headcount; flag when the last 12 months is above 15% ("level to be confirmed") | Same; the 15% level is marked "to confirm" in the response | ✅ | Owner: confirm 15% |
| 9 | Average tenure / age / new joiners (< 6 months) / net change | As defined | Same | ✅ | — |
| 10 | Attendance % and leave | Not defined in the guide (no Attendance spec) | Defined in code and tooltips: on-time, no-show, paid/unpaid leave, short hours (shift minimum from the profile's shift) | ⚠️ | Needs the Attendance spec to check against |
| **Empty and missing states** ||||||
| 11 | Missing values | Count as "Not recorded", never dropped | People gender/age: "Not recorded". Attendance: "No processed days yet" instead of zeros | ✅ | — |
| 12 | Empty chart | "—" or "No data for these dates" | "—" and per-view empty texts ("No processed days yet", "No one reports to you yet") | ⚠️ | Wording differs from "No data for these dates"; align if you want the exact text |
| 13 | Small groups | Hidden under 5: "Hidden · fewer than 5 people" | People KPIs and charts hide; Attendance gender/type table hides | ✅ | — |
| 14 | Birthdays | Day and month only | Day and month only | ✅ | — |
| **RBAC** ||||||
| 15 | Who sees HR Management | "HR and admins only" (guide §1, §9) | COMPANY for admin, super admin and the HR flag; TEAM (own reports) for managers and team leads | ↔ | Owner decision 5 Dec: managers and team leads see their own team |
| 16 | "HR and admins only" on the Attendance gender table | — | The gender breakdown is computed only for COMPANY scope, so the label is true | ✅ | — |
| 17 | Server-side scope | (owner rule) RBAC and row scope on the server through HrScopeService | Every HR endpoint uses `HrAccessService.assertTab` and HrScopeService | ✅ | — |
| 18 | Exports | (owner rule) | People CSV and daily Excel: COMPANY only. Monthly report: the Console register export, with its own access (managers and team leads get their team) | ✅ | Fixed in aa5f94a8 |
| **Layout and components** ||||||
| 19 | One filter row in the header | Dates · Department · Employment type · Search · Reset | Same on People and Attendance | ✅ | — |
| 20 | Date picker | Quick picks, FY switcher, 4×3 grid, Apply/Cancel | Shared DatePicker from People | ✅ | — |
| 21 | KPI cards | 4 per row, at most 8, equal height, count-up, alert flag in the label row | Same; audited | ✅ | — |
| 22 | Charts | One axis; legend for 2+ series; red only for needs-attention; no amber | Audited against the designs | ✅ | — |
| 23 | Responsive | 1680 / 1280 / 1024 / 820 / 390; no page side-scroll | Audited at 1280 and 390 (all views); the two 390 views at 2.19–2.36% strict were accepted | ⚠️ | 1680, 1024 and 820 not audited for Attendance |
| 24 | Reduced motion | All motion off | `prefers-reduced-motion` in both modules | ✅ | — |
| 25 | Readability | Text colours, minimum 11px, 30px targets, focus, Escape | Design tokens copied; Escape closes dialogs; focus visible | ✅ | — |
| **Owner decisions and allowed differences** ||||||
| 26 | No WFH, no "Where" column, no PDF | Owner | None present; tested | ✅ | — |
| 27 | No payroll for now | Owner, 5 Dec | Monthly register downloads the Console register export (.xlsx) or the CSV package (.zip); no payroll workbook, no Accounts link | ✅ | Fixed in aa5f94a8. Content identical to the Console file; only the "Generated at" time differs, as between any two downloads |
| 28 | Approvals use existing endpoints | Owner | Corrections, leave, Transfer to… and Other approvals all use the Console review queue | ✅ | Fixed in aa5f94a8 (API test compares with the Console calls) |
| 29 | Status to grant | Owner, 5 Dec | Present / Half Day picker on status corrections, sent as `grantedStatus` | ✅ | Fixed in aa5f94a8 (render test; no status corrections in the local data to try live) |
| 30 | My attendance and the monthly report backend unchanged | Owner | Pixel- and byte-identical (5 Dec) | ✅ | — |

## Conflicts list

1. Attendance footnote (row 5).
2. Monthly download file and audience (rows 18, 27).
3. Leave decision path (row 28).
4. Missing status picker (row 29).

All four are fixed in #255 (commit aa5f94a8, pushed 5 Dec). Still open: row 10 (needs the Attendance spec), row 12 (empty-chart wording), row 8 (15% level to confirm).
