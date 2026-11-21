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

- Outputs Delivered (KPI): needs a `Deliverable` model or an output quantity field on `Ticket`.
- Avg Hours per Output (KPI): needs Outputs Delivered (a `Deliverable` model or an output quantity on `Ticket`).
- Automatable Hours (KPI): needs an automation rating field on `Ticket` or `TaskType`.
- Hours and Outputs by Department (chart 3), outputs series: needs a `Deliverable` model or an output quantity on `Ticket` (the hours series is shown).
- Hours vs Outputs by Person (chart 4): needs a `Deliverable` model or an output quantity on `Ticket`.
- Avg Hours per Output Trend (chart 5): needs a `Deliverable` model or an output quantity on `Ticket`.
- Hours by Automation Rating (chart 6): needs an automation rating field on `Ticket` or `TaskType`.
- Business and Account filters: need a `Business` model and an `Account` model (rendered disabled with "All").

## 06 People

- (none yet)

## 03 Workday

- (none yet)

## 05 Accounts and Projects

- (none yet)

## 07 Assets

- (none yet)

## 08 Sales

- (none yet)

## 09 Business Overview

- (none yet)
