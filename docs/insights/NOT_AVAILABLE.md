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

- (none yet)

## 07 Assets

- (none yet)

## 08 Sales

- (none yet)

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
