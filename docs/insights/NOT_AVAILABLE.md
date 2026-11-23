# Insights: not available yet

Items on the Night Blue dashboards that cannot be computed from stored data. Each card stays in place and shows "—" or an empty frame with "Not available yet". One line per item: item, then the exact field or model that is missing. Sections follow the stack order of the pull requests; each branch fills only its own section.

## 01 Attendance

- Business filter: rendered disabled with the single option "All". The schema has no `Business` model and `User` has no business field.
- Account filter: rendered disabled with the single option "All". The schema has no `Account` (client account) model and `User` has no account field.

## 02 Leave

- Business filter (rendered disabled, "All"): needs a `Business` model and a business field on `User`.
- Account filter (rendered disabled, "All"): needs an `Account` (client account) model and an account field on `User`.

## 10 Data Health

- Business filter: rendered disabled with the single option "All". needs a `Business` model (none in the schema; `User` has no business field).
- Account filter: rendered disabled with the single option "All". needs an `Account` (client account) model (none in the schema).
- Open Issues Trend, past month ends for Tickets Missing Fields, People Missing Details and Months Not Closed: needs a history of past values (no audit of `Ticket` field changes, `User` profile changes or `AttendanceMonthClose` status changes). The trend draws only Timers Over 10 Hours (`ticket_time_logs`) and Reviews Over 2 Days (`review_cycle_logs`), which keep start and end times.

## 04 Work and Output

- Outputs Delivered (KPI): needs a `Deliverable` model or an output quantity field on `Ticket`.
- Avg Hours per Output (KPI): needs Outputs Delivered (a `Deliverable` model or an output quantity on `Ticket`).
- Automatable Hours (KPI): needs an automation rating field on `Ticket` or `TaskType`.
- Hours and Outputs by Department (chart 3), outputs series: needs a `Deliverable` model or an output quantity on `Ticket` (the hours series is shown).
- Hours vs Outputs by Person (chart 4): needs a `Deliverable` model or an output quantity on `Ticket`.
- Avg Hours per Output Trend (chart 5): needs a `Deliverable` model or an output quantity on `Ticket`.
- Hours by Automation Rating (chart 6): needs an automation rating field on `Ticket` or `TaskType`.
- Business and Account filters: need a `Business` model and an `Account` model (rendered disabled with "All").

## 06 People

- People on 3+ Accounts (KPI): needs a client `Account` model and a link from `User` to accounts; neither exists.
- Accounts vs Hours by Person (chart 4): needs a client `Account` model linked to `User` and to ticket hours (`ticket_time_logs`); neither exists.
- Probation Ending by Department (chart 6): needs a probation end date; `EmploymentPeriod` stores only `probationStatus`, and `User.probationPeriod` is free text ("6 months").
- Business and Account filters: rendered disabled with the single option "All" (no `Business` or `Account` model).

## 03 Workday

- Business filter: rendered disabled with the single option "All". The schema has no `Business` model and `User` has no business field.
- Account filter: rendered disabled with the single option "All". The schema has no `Account` (client account) model and `User` has no account field.

## 05 Accounts and Projects

- Active Accounts (KPI, "—"): needs an `Account` model (no account table, no `tickets.accountId` / `projects.accountId`).
- Outputs Delivered (KPI, "—"): needs a `Deliverable` model or an output quantity on `Ticket`.
- Hours by Account (chart 2, "Not available yet"): needs an `Account` model and an account on `Ticket` or `Project`.
- Hours vs Outputs by Account (chart 4, "Not available yet"): needs an `Account` model and a `Deliverable` model / output quantity.
- Account split of "Hours by Month and Account" (chart 1) and "Hours by Department and Account" (chart 3): needs an `Account` model; both charts show the hours split into "In a project" and "No project" instead.
- Business and Account filters: rendered disabled with "All" (no `Business` / `Account` model).

## 07 Assets

- None: every KPI and chart comes from stored asset records. Monthly Rent and Rent by Month use the stored `AssetRentalPayment.monthlyRent`.

## 08 Sales

- Follow-ups Missed (KPI): needs a stored "done" state on `FollowUp` (`sales_followups.status` is always 'Pending'; no endpoint changes it), so a past date does not show a missed follow-up.
- Open Deals (KPI): needs a defined open/won/lost value for `Deal.stage` (free text, no list) and deals saved from a Sales screen (only POST /sales-crm/leads/:id/deals writes one; no screen calls it).
- Deals Won (KPI): needs `Deal` won state and won date (no `wonAt`/`closedAt` field; `stage` is free text).
- Value Won (KPI): needs `Deal` won state and won date (no `wonAt`/`closedAt` field); `Deal.value` alone cannot say what was won when.
- Leads and Deals Won by Owner (chart 3, Deals Won series only): needs `Deal` won state and won date. The Leads series is shown from stored `sales_leads`.
- Follow-ups vs Deals Won by Owner (chart 4): needs `Deal` won state and won date.
- Value Won Trend (chart 5): needs `Deal` won state and won date.
- Open Deals by Stage (chart 6): needs a defined open/won/lost value for `Deal.stage` (free text, no list).
- Business filter: rendered disabled with the single option "All". The schema has no `Business` model.
- Account filter: rendered disabled with the single option "All". The schema has no `Account` (client account) model.

## 09 Business Overview

- Businesses (KPI): needs a `Business` model (none in `schema.prisma`).
- Active Accounts (KPI): needs an `Account` (client account) model (none in `schema.prisma`).
- Outputs Delivered (KPI): needs a `Deliverable` model or an output-quantity field on `Ticket`.
- Hours by Month and Business (chart 1): needs a `Business` model and a business link on `Ticket` or `Project`.
- Hours by Business (chart 2): needs a `Business` model and a business link on `Ticket` or `Project`.
- Hours by Department and Business (chart 3): needs a `Business` model and a business link on `Ticket` or `Project`.
- Hours vs Outputs by Department (chart 4): needs a `Deliverable` model or an output-quantity field on `Ticket` (hours alone are not shown in its place).
- Outputs Trend by Business (chart 5): needs a `Deliverable` model or output quantity, and a `Business` model.
- Business and Account filters: rendered disabled with the single option "All" (no `Business` or `Account` model).
