# Insights: not available yet

Items on the Night Blue dashboards that cannot be computed from stored data. Each card stays in place and shows "—" or an empty frame with "Not available yet". One line per item: item, then the exact field or model that is missing. Sections follow the stack order of the pull requests; each branch fills only its own section.

## 01 Attendance

- Business filter: rendered disabled with the single option "All". The schema has no `Business` model and `User` has no business field.
- Account filter: rendered disabled with the single option "All". The schema has no `Account` (client account) model and `User` has no account field.

## 02 Leave

- Business filter (rendered disabled, "All"): needs a `Business` model and a business field on `User`.
- Account filter (rendered disabled, "All"): needs an `Account` (client account) model and an account field on `User`.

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

- (none yet)
