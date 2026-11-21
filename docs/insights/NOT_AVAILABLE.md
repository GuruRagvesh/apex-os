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

- (none yet)
