# Insights: not available yet

Items on the Night Blue dashboards that cannot be computed from stored data. Each card stays in place and shows "—" or an empty frame with "Not available yet". One line per item: item, then the exact field or model that is missing. Sections follow the stack order of the pull requests; each branch fills only its own section.

## 01 Attendance

- Business filter: rendered disabled with the single option "All". The schema has no `Business` model and `User` has no business field.
- Account filter: rendered disabled with the single option "All". The schema has no `Account` (client account) model and `User` has no account field.

## 02 Leave

- (none yet)

## 10 Data Health

- (none yet)

## 04 Work and Output

- (none yet)

## 06 People

- (none yet)

## 03 Workday

- (none yet)

## 05 Accounts and Projects

- Active Accounts (KPI, "—"): needs an `Account` model (no account table, no `tickets.accountId` / `projects.accountId`).
- Outputs Delivered (KPI, "—"): needs a `Deliverable` model or an output quantity on `Ticket`.
- Hours by Account (chart 2, "Not available yet"): needs an `Account` model and an account on `Ticket` or `Project`.
- Hours vs Outputs by Account (chart 4, "Not available yet"): needs an `Account` model and a `Deliverable` model / output quantity.
- Account split of "Hours by Month and Account" (chart 1) and "Hours by Department and Account" (chart 3): needs an `Account` model; both charts show the hours split into "In a project" and "No project" instead.
- Business and Account filters: rendered disabled with "All" (no `Business` / `Account` model).

## 07 Assets

- (none yet)

## 08 Sales

- (none yet)

## 09 Business Overview

- (none yet)
