# Step 0 · Read-only discovery for Analytics → Work and Productivity + Team

**Date:** 8 Dec 2026.

**Code:** `staging` at **`57d12c6a`**, on local branch `wp/step0-discovery` with no commits.

**Read-only:** no code, setting or data was changed. No database was queried, staging included.

**Evidence:** each finding gives `path:line`, with paths relative to the repo. Each is marked **V** (Verified), **NF** (Not found), **C** (Conflicting) or **D** (Decision required).

**Inputs:**
- `docs/design/work-productivity/` and `docs/design/team/` do not exist yet, so **`wp-tickets.html` is not in the repo**.
- The other HTML designs are still to come.
- No numbers in this report come from a design.

---

## Owner decisions (9 Dec 2026)

All recommended answers to Q1–Q15 were accepted ("go with recommendations"). In particular: Projects is not built; the index migration name is approved, but the migration is added only as its own PR, and it waits before merging.

---

## Stop points: decisions needed before PR 1

1. **Insights already has a Tickets, Workday and Projects dashboard. The HR switch already sends their addresses to HR.**
   - Insights 03 Workday, 04 "Work and Output" (tickets), 05 "Accounts and Projects" and 06 People exist (`frontend/components/insights/insights-nav.ts:24-35`; backend `backend/src/modules/platform/insights/{workday,tickets,projects,people}/`). **V**
   - Each has a definitions file headed "Status: PROPOSED", for example `insights/tickets/tickets.definitions.ts:9`. **V**
   - When `analytics.hrManagement` is on, `/analytics` and every `/insights/*` address are hidden and redirected to HR or Home (`frontend/components/hr-management/hr-nav.ts:80, 106-129`). **V**
   - **Recommendation:** promote the Insights rules that survive this report into the one shared definitions file, rather than writing them a third time. In PR 7, re-point those redirects to the new tabs, behind the new switches.
2. **No "Cancelled", "Blocked" or "Archived" status exists.**
   - The statuses are PENDING_APPROVAL, OPEN, IN_PROGRESS, REVIEW, DONE and CLOSED (`backend/prisma/schema.prisma:2778-2785`). **V**
   - Cancelling means CLOSED plus `cancelledAt` (`tickets.service.ts:2177-2182`).
   - Blocked is a flag (`isBlocked`, schema `:456-459`).
   - There is no soft delete: `remove()` deletes the row for good (`tickets.service.ts:3422`).
3. **"Finished, dated by its first DONE" cannot come from the ticket row.**
   - Reopening clears `actualCompletedAt`, `resolvedAt` and `closedAt` (`tickets.service.ts:2114-2120`).
   - The first DONE survives only in `TicketHistory` (field `status`, newValue `DONE`).
   - `TicketHistory` is not written when a ticket is created, when `processApproval` runs, or when a meeting ticket is created or synced (`tickets.service.ts:634`; `backend/src/modules/platform/workday/meeting-tickets.ts:111-157`). **C**
   - **Recommendation:** date a finished ticket by its first history row with DONE; when there is none, use `finishedAt()` (`insights/tickets/tickets.definitions.ts:44-52`).
4. **Meeting tickets are counted in the Tickets page totals.**
   - Every meeting creates a TASK ticket that is already DONE, with no time rows (`meeting-tickets.ts:111-131`).
   - The Kanban leaves them out (`tickets.service.ts:3460-3463`).
   - **Recommendation:** leave meeting tickets out of every Tickets count. Their time already lives in Workday meetings.
5. **"Idle hours" is not stored.**
   - `WorkSession.totalIdleMinutes` and `totalLoggedMinutes` are never written (`backend/src/modules/platform/workday/workday.definitions.ts:15`). **V**
   - Idle shows only as `AttendanceEvent` rows: `IDLE_DETECTED` with `metadata.idleDuration`, then `RESUME_WORK` (`workday.service.ts:1045, 1087`).
   - **Recommendation:** show the Idle card as "Not available yet". The alternative is an owner-approved measure rebuilt from events, under its own name.
6. **"Hours present" on HR Attendance is not first punch to last punch.**
   - The HR tab shows the stored `DailyAttendance.workedMinutes`. When that is 0, it falls back to the sum of session lengths (`backend/src/modules/platform/hr-analytics/attendance/hr-attendance.compute.ts:764-765`). **C** against the Part 5 definition.
   - **Recommendation:** HR is built and must not change. Team shows exactly what HR shows, and the dictionary entry is reworded to match.
7. **Team cannot reach the attendance service today.**
   - `HrAnalyticsModule` exports only `HrScopeService` (`hr-analytics.module.ts:21`).
   - `HrAttendanceService.dailyFor` is private (`hr-attendance.service.ts:343`).
   - Every public method passes the HR switch check (`:132` and others).
   - **Recommendation:** in PR 4, make a small approved edit to a shared file: export the service, and add one public read method that takes a scope and skips the HR switch. Team then checks `analytics.team` itself.
8. **The Testing exclusion lives only inside HR analytics.**
   - It is `EXCLUDED_DEPARTMENT_NAMES` (`backend/src/modules/platform/hr-analytics/hr-scope.constants.ts:7`), applied in `HrScopeService.userWhere` (`hr-scope.service.ts:66-74`).
   - `visibleUserIds` does not apply it.
   - **Recommendation:** in PR 1, move the rule to `backend/src/common/` and import it in both places. This edits a shared file.
9. **The Projects page cannot pass the Step 0 C test.**
   - Health and "at risk" are worked out only in the browser (`platforms/operations/projects/project-management/frontend/lib/project-status.ts:60-80`).
   - Nothing reads `Project.status`, which is set only by hand (`projects.service.ts:207-211`).
   - The Insights projects rule disagrees with the page (`insights/projects/projects.definitions.ts:23-34, 63-78`).
   - **Recommendation:** do not build Projects in this programme. See section C.
10. **Indexes are needed. They are an add-only migration, and I stop before it.** See G24. Proposed name: `20261209000000_work_analytics_indexes`.

---

## A · App structure and access

### 1. Navigation, switches, fixtures, Leadership / Data Health

**Analytics section in the sidebar**
- It renders at `frontend/components/layout/sidebar.tsx:452-459`. **V**
- It shows for Team Lead and above (`:246, 249`), or when the HR item exists (`:151`).
- `MANAGER_NAV` holds Analytics and the Attendance Console (`:83-86`).

**HR Management item and routes**
- The item comes from `hrManagementNavItem` (`frontend/components/hr-management/hr-nav.ts:26-29`). Its base is `HR_BASE = '/analytics/hr'` (`:15`).
- The sidebar learns what to show from `GET /hr-analytics/access` (`use-hr-access.ts:14`). **V**
- Routes: `frontend/app/(dashboard)/analytics/hr/{layout,page}.tsx` plus `people/`, `attendance/` and `assets/`, all wrapped in `HrShell`. **V**

**Switches**
- Code is in `backend/src/modules/platform/feature-flags/`.
- The 5 keys are a fixed list (`feature-flags.definitions.ts:10-16`), stored in one AppSetting row, `feature_flags` (`:21`).
- Anything other than literal `true` counts as OFF (`feature-flags.service.ts:69-71`).
- A tab is on only when the parent and its own switch are both on (`hr-access.service.ts:98-100`). **V**

**Changing a switch**
- The endpoint is `PATCH /feature-flags/:flag` (not PUT), Super Admin only (`feature-flags.controller.ts:29-41`).
- It takes `{enabled, reason}`, with a reason of 3–500 characters (`feature-flags.dto.ts:13-20`).
- The change is audited as an `OperationalEvent` `FEATURE_FLAG_CHANGED` inside a Serializable transaction (`service.ts:136-173`).
- The settings screen is `frontend/components/hr-management/FeatureSwitchesSettings.tsx`. **V**
- New keys must be added in three places: the definitions list, the DTO's `@IsIn`, and the frontend `FeatureFlagKey` (`hr-api.ts:27`).

**Dev-only fixture routes**
- `frontend/app/dev/{hr-people,hr-attendance,hr-assets,my-assets}-fixture/page.tsx`. **V**
- They return `notFound()` in production (for example `hr-people-fixture/page.tsx:7`).
- The tabs accept a `fixture` prop (`attendance-tab.tsx:120`, `people-tab.tsx:177`, `assets-tab.tsx:64`).

**Leadership / Data Health**
- There is **no reserved nav item or switch** for either one. **NF**
- So PR 1 has nothing to remove from the navigation config.
- Data Health still exists, and stays, in two places:
  - Insights tab 10 (`insights-nav.ts:34`; `backend/src/modules/platform/insights/data-health/`);
  - the attendance Data Health panel (`backend/src/modules/platform/attendance/recovery/data-health.ts`).
- Neither is deleted.

### 2. Roles, page permissions, scope

**Roles and page rules**
- Six roles exist (`backend/src/shared/constants/roles.ts:1-8`). `isHR` is a user flag (`schema.prisma:23`). **V**
- `RolesGuard` checks only the role name, and lets through any handler without `@Roles` (`backend/src/shared/guards/roles.guard.ts:14-17`).
- There is no central page-permission map. **NF** Each module checks its own pages (`hr-scope.service.ts:47-52`, `insights-dashboards.ts:44-50`).
- `JwtStrategy` rejects inactive users, system accounts, expired access and revoked sessions (`backend/src/modules/core/auth/strategies/jwt.strategy.ts:32-41`). **V**

**What `visibleUserIds` returns** (`backend/src/common/services/operational-hierarchy-scope.service.ts`) **V**:

| Viewer | Returns |
|---|---|
| SUPER_ADMIN, ADMIN, any user with `isHR` | All active, non-system managers, team leads, employees and interns, except the viewer. Admins are excluded. The admin's top-bar department narrows the list. (`:54-68`, `:233-241`) |
| MANAGER | People linked through HierarchyAssignment, led Teams and OrganizationReportingLine, followed down the chain, plus ManagerDeptAccess. Never other managers. (`:84-215`, `:195-204`, `:7`) |
| TEAM_LEAD | The same links, plus employees and interns in the lead's home department. A COMPANY assignment widens this to everyone. (`:84-215`) |
| EMPLOYEE, INTERN | Nobody (`:71-73`) |

- **Leavers (inactive users):** always excluded (`:234`). **V**
- **System accounts:** excluded (`:235`). **V**
- **Deleted users:** the User model has no `deletedAt`. **NF**
- **Transferred users:** a department or team link counts only while the people are still in that department (`:150-152, 162, 166`). **V**
- **Testing department:** not excluded here (see stop point 8).
- **Scope mismatch (D):**
  - The HR COMPANY scope does not use `visibleUserIds`. It covers every role, admins and leavers included (`hr-scope.service.ts:26-29, 57`).
  - The HR TEAM scope does use it, so it covers active people only (`:58-60`).
  - The W&P / Team plan follows the brief: `visibleUserIds` for everyone.
  - Consequence: on company views, leavers' past tickets and sessions drop out. See question Q4.

**Order of checks on HR endpoints** (copy this order) **V**:
1. `JwtAuthGuard` (`hr-analytics.controller.ts:44`).
2. `HrAccessService.assertTab`: switch off → 404; scope NONE → 403 (`hr-access.service.ts:88-96`).
3. Service checks, for example CSV only for COMPANY scope.
4. `scopes.userWhere(scope)`, which applies the Testing exclusion and drops system accounts.

### 3. Reusable pieces from the HR build

All are under `frontend/components/hr-management/` unless a full path is given.

| Piece | Where | Note |
|---|---|---|
| Ported CSS | `hr-management.module.css` (shell); `people/people.module.css`, `attendance/attendance.module.css`, `assets/assets.module.css` | Tokens to be checked against Part 3.2 in PR 1 |
| Shell | `hr-shell.tsx` (`HrShell`, `HrHero`, `HrNotAvailable`) | Generalise it, or wrap it in a second shell |
| SVG charts | `people/people-charts.tsx` (`Chart`, `ChartCard`, `Legend`, `HiddenTable`), already reused by Attendance and Assets | |
| UI helpers | `people/people-ui.tsx` (tooltips, `useCountUp`, `useBoxWidth`); `attendance/attendance-ui.tsx` (formatters, `Empty`, `nice`) | |
| Filter row | Inline markup in `people/people-tab.tsx:220-238` | Not a component yet; extract it in PR 1 |
| Date / FY pop-up | `DatePicker` and `capRange` (`people/people-tab.tsx:37-41`); `people/people-range.ts` (`fyStartOf`, quick picks) | |
| CSV with formula-injection protection | Server side only, **copied in 5 places**: `hr-people.compute.ts:560-568`, `hr-assets.compute.ts:665-683`, `attendance/console/export/report-csv.ts:47`, `tickets.service.ts:139`, `sales-crm-exports.service.ts:36` | Recommendation: one shared helper in `backend/src/common/` for the new code; leave the existing copies alone |
| Switch, audit and settings UI | `feature-flags/*`, `FeatureSwitchesSettings.tsx` | |
| Retirement and redirect | `hr-nav.ts` (`RETIRED_HREFS`, `retiredRedirectTarget`), `retired-page-redirect.tsx` | |
| PostgreSQL test helpers | `backend/test/integration-pg/` (`db-guard.ts`, `harness.ts`, `hr1-hr-management-scope.int-spec.ts`, plus the Insights workday, ticket and project specs `i3n`, `i4n`, `i5n`) | |
| Pixel-diff | **No script is committed.** **NF** Only results exist, in `docs/hr-management/OVERNIGHT-REPORT.md:50-58`. Playwright is in `e2e/` | PR 1 must commit the pixel-diff script |

### 4. Overlapping work

- One PR is open: #305, Sales CRM lead card. Low overlap.
- 11 unmerged branches from 2–4 Nov touch the same KPI code:
  - `fix/kpi-completion-time`, `fix/kpi-reporting-week`, `fix/kpi-overdue-project-health`, `fix/kpi-rework-rate`, `fix/kpi-ticket-completion` and `feat/kpi-review-backlog-ages` touch `analytics.service.ts`, `projects.service.ts` and `ticket-outcomes.ts`.
  - `security/hierarchy-scope-resolver` adds a second scope service.
  - Also `integration/p0-analytics`, `fix/analytics-list-truncation`, `fix/ticket-sla-integrity`, `fix/workday-auto-close-reliability` and `feat/data-health-panel`.
  - **D:** keep or abandon them. Question Q10.

---

## B · Tickets

### 5. Statuses and transitions

**Allowed transitions** (`backend/src/common/services/ticket-access.service.ts:381-388`) **V**:

| From | Allowed to |
|---|---|
| PENDING_APPROVAL | Only through `processApproval`, to OPEN or CLOSED |
| OPEN | IN_PROGRESS, CLOSED |
| IN_PROGRESS | OPEN, REVIEW, DONE, CLOSED |
| REVIEW | OPEN, IN_PROGRESS, DONE (only through `approve()`), CLOSED |
| DONE | OPEN, IN_PROGRESS, CLOSED |
| CLOSED | Nothing (final) |

**Overrides:**
- An in-scope reviewer can force DONE or CLOSED (`:411`).
- An employee can close their own TASK while it is OPEN or IN_PROGRESS (`:398-407`).

**Labels in the app:** Pending Approval, Open, In Progress, Under Review, Done, Closed (`platforms/operations/tickets/lifecycle/shared/ticket-vocabulary.ts:33-41`).

**Proposed mapping (D):**

| Design label | Rule |
|---|---|
| To do | OPEN |
| In progress | IN_PROGRESS |
| Waiting for review | REVIEW |
| Finished | DONE, or CLOSED after DONE |
| Cancelled | CLOSED never finished |
| Not shown | PENDING_APPROVAL (a request, not work yet; it has its own queue) |
| Blocked | A marker on the open rows, not a status |

### 6. Tickets page vs Kanban **V**

**Tickets page**
- The KPIs come from `GET /tickets/stats`, which ignores the page filters. "All" is the sum of `byStatus`.
- It covers **every status in role scope, meeting tickets included** (`tickets.service.ts:3425-3433`; `frontend/app/(dashboard)/(operations)/tickets/page.tsx:180-183, 368-370`).

**Kanban**
- `GET /tickets/kanban` leaves out PENDING_APPROVAL, CLOSED **and meeting tickets** (`tickets.service.ts:3460-3463`). There is no paging.
- "All" is the sum of the 4 lanes (`KanbanScreen.tsx:617`).

**What explains the example numbers:**
- 849 − 845 = **4 meeting tickets** in DONE.
- 1,114 − 951 = **163** = CLOSED + PENDING_APPROVAL + those 4.
- Open, In progress and Under review match because meeting tickets are never in those statuses.
- Overdue matches because both use `TicketTimingService`.

**Rule I propose for the analytics:**
- **Open** matches the Kanban by rule: OPEN + IN_PROGRESS + REVIEW, no meeting tickets.
- **Finished** includes CLOSED-after-DONE, which neither page shows as a separate number.
- The PR 2 reconciliation will check this by ticket ids.

### 7. Ticket kinds, the type tree, meetings **V**

**Kinds**
- The `TicketType` enum has 9 values (schema `:2811-2821`).
- Only **TASK, QUERY and HELP** can be created (`tickets.service.ts:1504`), and the type cannot change afterwards (`:1986-1988`).

**Type tree:** Department → `TaskType` (schema `:793`; `departmentId` can be null; `isGlobal`) → `TaskSubtype` (`:809`), plus free text in `customSubtypeText`.

**Telling tickets apart**

| Kind | How to recognise it |
|---|---|
| Work | TASK, no linked meeting |
| Service request | QUERY or HELP; routed through `requestingDepartmentId`, `targetDepartmentId`, `isCrossDepartment` (schema `:462-466`) |
| Asset ticket | HELP with an `AssetRequest.ticketId` |
| Meeting ticket | Has a `Meeting.ticketId` link |

**Double counting with meetings:**
- **None in hours.** Meeting tickets have no time rows, and starting a meeting pauses the timers (`workday.service.ts:845-850`).
- **Yes in ticket counts**, unless meeting tickets are left out (stop point 4).
- A meeting ticket awaiting approval sits in DONE with `approvalState` PENDING (`meeting-tickets.ts:118-125`).

### 8. Status history

- `TicketHistory` (schema `:777-791`) has field, oldValue, newValue, changedById, changedAt. **V**
- It is written on status, assignee, priority and title changes (`tickets.service.ts:2185-2194, 2324`) and on block and unblock (`:2572`).
- **Gaps:** no row on create, on approval of a PENDING_APPROVAL ticket, or for meeting tickets. **C**

**What can be rebuilt for past dates:**
- **First DONE:** from `TicketHistory`. How far back it goes needs a read-only count on staging (Appendix query 3).
- **Sent for review:** `ReviewCycleLog.reviewStartedAt`, one per round. **V**
- **Decision time:** `ReviewCycleLog.reviewEndedAt` plus `decision`. **V**

**Cannot be drawn for past dates:**
- open-by-status on a past day;
- overdue on a past day (the due time depends on status, SLA and block state at that moment);
- "blocked" on a past day.

So no historical overdue trend and no historical backlog.

### 9. Timestamps and tracked work

**Timestamps on the ticket** (`tickets.service.ts:2099-2182`) **V**:

| Field | Set when |
|---|---|
| `actualStartAt` | First move to IN_PROGRESS |
| `actualCompletedAt`, `resolvedAt`, `closedAt` | On DONE |
| `cancelledAt` | On CLOSED |
| `submittedAt`, `reviewStartedAt`, `reviewDueAt` | On entering REVIEW |

- There are no `startedAt`, `reopenedAt` or `completedAt` columns. **NF**
- Reopening clears the completion and review stamps.

**"Tracked Work Minutes"**
- It does not exist. **NF / C**
- The export column is **"Elapsed Hours"** (`tickets.service.ts:3366-3369, 3382`), from `getEmployeeWorkSecondsMany` (`ticket-ledger.service.ts:478-493`).
- That rule is: ASSIGNEE rows with `countsAsWork = true`. A finished row counts `durationSeconds`; **a running timer counts up to now**.
- The same rule is in `analytics.service.ts:17-21, 186-192` (WORK and REWORK, split by day).
- **"Hours tracked" uses this rule.** A running timer is left out of past-period totals and shown only in the live "Timer over 10 hours" tile. (D)
- Do not copy `team-insights.service.ts:480-482` or `home-insights.service.ts:147-153`. Both add reviewer time to ticket time. **C**

**`TicketTimeLog`** (schema `:1167-1199`) **V**:
- Fields: stage, ownerType, startedAt, endedAt, durationSeconds, countsAsWork, pauseReason, workSessionId, breakLogId.
- Stages: WORK, REVIEW, REWORK, MEETING, BLOCKED.
- A running timer has `endedAt` = null.
- Each person can have only one running timer, enforced by a partial unique index (`migrations/20261002000000_one_active_timed_ticket_per_user/migration.sql:43-45`).
- So **"timer overlap" within ASSIGNEE and REVIEWER rows should be impossible** after 2 Oct 2026. Older rows may overlap.

**Times shown in the ticket page and analytics** (`getTicketTimers`, `ticket-ledger.service.ts:214-323`; `backend/src/common/services/review-metrics.ts:1-98`) **V**:

| Label | Computed as |
|---|---|
| Employee work time | Productive ASSIGNEE seconds |
| Reviewer active time | Productive REVIEWER seconds |
| Review turnaround | Wall-clock `reviewEndedAt − reviewStartedAt`, summed over rounds, plus the live round |

### 10. Overdue and completed

**Overdue: the server rule that survives** is `TicketTimingService.getTimingState(...).isOverdue` (`backend/src/common/services/ticket-timing.service.ts:72-200`).
- DONE, CLOSED and cancelled are never overdue. Blocked is paused.
- The due time depends on status:
  - REVIEW: `reviewDueAt`, or the review SLA.
  - IN_PROGRESS: `executionDueAt`, then start + estimate, then `dueDate`, then the priority SLA.
  - OPEN: scheduled start + estimate, else `dueDate`.
- Used by stats, the ticket list, dashboard, analytics, alerts and the Insights tickets dashboard. **V**

**Overdue: rules that disagree (C)**
- `team-insights.service.ts:122-137` (no SLA fallback).
- `project-status.ts:65-69` (browser, `executionDueAt || dueDate`).
- `ticket-visibility.ts:90-120` (`scheduledEndAt || dueAt`).
- `productivity-timeline.service.ts:64`.

**Completed: the rule that survives** is `finishedAt()`: DONE, or CLOSED when it was completed before it was cancelled (`insights/tickets/tickets.definitions.ts:44-52`).

**Completed: rules that disagree (C).** These count every CLOSED ticket as done, so cancelled tickets count as finished:
- `analytics.service.ts:30, 122, 387`
- `home-insights.service.ts:10`
- `dashboard.service.ts:567`
- `team-insights.service.ts:114-120`
- `project-status.ts:57`

**Completion date also disagrees (C):**
- `actualCompletedAt ?? resolvedAt ?? closedAt` (`analytics.service.ts:113-115`)
- `resolvedAt` only (`dashboard.service.ts:567`)
- `closedAt` only (`home-insights.service.ts:133`)

### 11. Review rounds (`ReviewCycleLog`, schema `:1201-1236`) **V**

**Lifecycle**
- A round opens on entering REVIEW: `cycleNo` + 1, with **`assigneeId` = the assignee at that moment, so it is kept** (`tickets.service.ts:2329-2335`; ledger `:1237-1259`).
- **Pending** means `decision IS NULL` (ledger `:1230-1234`).
- `reviewerId` is set at Start Review or at the decision (`tickets.service.ts:2979`).

**Decisions**
- APPROVED (`:3227`).
- REWORK, which also sets `reworkStartedAt` and `reworkEstimatedMinutes` (`:2314, 3290`).
- WITHDRAWN, when the worker pulls the ticket back (`:2311`).
- CANCELLED, when the ticket leaves REVIEW to OPEN or CLOSED (`:2307`).

**Rework and resubmission**
- Resubmitting closes the rework segment (`:2398`).
- `Ticket.reworkCount` goes up by 1 on each real send-back (`:2087-2100`).

**What this gives the dashboard**
- **Self-approved** = decision APPROVED and `reviewerId = assigneeId` on that round. It is computable, and the source is verified.
- **Waiting for review** = REVIEW status with an open round. **Review age** = now − that round's `reviewStartedAt`.

### 12. Estimate, priority, dates, reminders **V** (Ticket, schema `:418-473`)

- **Estimate:** `estimatedMinutes` (Int) is the current field. `estimatedTime` (Float, hours) is legacy. Rework estimates are stored separately on the round.
- **Priority:** LOW, MEDIUM, HIGH, URGENT.
- **Due date:** one DateTime, `dueDate`; date and time are merged on import (`tickets.service.ts:1664`).
- **Planned window:** `scheduledStartAt` and `scheduledEndAt`. `executionDueAt` and `reviewDueAt` are worked out by the server.
- **Reminders:** `scheduledFor` and `scheduleRecurring`. They only send notifications (`scheduler.service.ts:214-290`).
- **How many tickets have an estimate:** not measured (Appendix query 1).

### 13. Bulk creation

- There is no origin field on a ticket. **NF**
- Bulk creation (`POST /tickets/bulk`, up to 100 rows, also used by "Duplicate"), Excel import and single creation all write the same `TICKET_CREATED` activity (`tickets.service.ts:1354-1362, 1598-1655`).
- The template id is not stored, and "ticket defaults" are user preferences only.
- **So bulk-created tickets cannot be told apart.** The only effect visible in the data is many tickets with the same `createdAt` minute and creator. No KPI depends on this.

### 14. Work type "General", missing descriptions

- "General" is a seeded global TaskType: `departmentId` null, `isGlobal` true, name `General` (`backend/prisma/scripts/seed-task-types.ts:14`). No code looks it up. **D**
- Recommended rule: `taskType.isGlobal = true AND taskType.name = 'General'`, kept in the definitions file.
- `Ticket.description` can be null (schema `:422`). The share of tickets with no description is not measured (Appendix query 1).

---

## C · Projects

### 15. Project data and formulas

**Data**
- `tickets.projectId` can be null and is indexed (schema `:430, 499`). Meeting tickets never have one. **V**
- Fill rate: not measured (Appendix query 1).
- Models: `Project` (`:343-366`, status ACTIVE / ON_HOLD / COMPLETED / CANCELLED / ARCHIVED), `ProjectStage` (free-text status, checked in code), `ProjectMember`, and `ProjectTeamAssignment` (per-team output target).

**Progress**
- It is `round((DONE + CLOSED) / all linked tickets × 100)`.
- The server computes it only on the detail page (`projects.service.ts:98-105`). The list card computes it in the browser (`ProjectsScreen.tsx:34-36`).
- **Cancelled tickets count as done.** **C**

**Health / "at risk"**
- Worked out only in the browser (`project-status.ts:60-80`). The first matching rule wins:
  1. any overdue ticket → AT_RISK;
  2. any ticket in review → NEEDS_REVIEW;
  3. no tickets → NO_WORK;
  4. progress 100% → ALL_DONE;
  5. otherwise HEALTHY.

**Why an active project shows 100% and a completed one 91% and at risk**
- `Project.status` is a manual field that no formula reads.
- An ACTIVE project whose tickets are all done shows 100%.
- A project marked COMPLETED with 10 of 11 tickets done shows 91%. If the open ticket is past due, it is also at risk.
- The browser's overdue rule also counts PENDING_APPROVAL tickets, unlike the server rule.

**"Minutes of output per day"**
- It is an output target (1–1440) on Project, ProjectTeamAssignment and Ticket, for the content department only (`projects.service.ts:422-461`).
- Only the ticket-level value is used, as a benchmark (`productivity-timeline.service.ts:279`). The project-level value is only displayed. **D**

**Can it be reused?** Only `findOne` progress and `getStats` counts are computed on the server. The list's health and progress are not.

**Result:** the gate "same formulas, computed on the server, same totals" is **not met**. Recommendation: do not build Projects in this programme. That leaves PR 6 out.

---

## D · Workday

### 16. WorkSession (schema `:832-864`)

**One session per person per day? No.** **V**
- The unique `(userId, date)` key was dropped (`migrations/20260603165000_fix_workday_autoclose_resume_sessions/migration.sql:7-28`).
- A resumed session links back through `continuationOfSessionId` (`workday.service.ts:1117-1140`).
- **Daily figures must add up every session of that person-day.**

**Status** is free text (no enum). **D**
- Values in use: LOGGED_IN, WORKING, ON_BREAK, IDLE, LOGGED_OUT, AUTO_CLOSED (`workday.service.ts:212, 251, 832, 1024`; `scheduler.service.ts:391`).

**What the minutes mean** **V**
- `totalWorkMinutes` = (end − `startWorkAt`) − **non-meeting** break minutes, written when the session closes (`workday.service.ts:571-590`).
- **Work includes meetings and idle time.**
- A **CALL** break counts as a break, not as a meeting (`:782, 826, 912`).
- `totalBreakMinutes` is kept up to date as breaks end (`:912`).
- `totalIdleMinutes` and `totalLoggedMinutes` are never written (stop point 5).
- Live figures for an open session come from `calculateWorkdayRuntime` (`workday.calculation.ts:29-85`).

### 17. Can working intervals be rebuilt? Yes, except idle. **V**

| Source | Interval fields |
|---|---|
| Sessions | `loginAt`, `startWorkAt`, `logoutAt` (`:836-839`) |
| Breaks | `startAt`, `endAt`, `breakType`, `meetingId` (`:866-899`) |
| Ticket timers | `startedAt`, `endedAt`, linked to the session and the break (`:1167-1199`) |

- A person can have **only one open break at a time** (`workday.service.ts:799, 891`), so meetings and breaks never overlap.
- So **Non-meeting work = work − meeting minutes**, which is exact.
- A per-minute rebuild of all three sources already exists (`backend/src/modules/platform/insights/workday/productivity-timeline-v2.service.ts:7-18, 108-161`). It is a candidate for Productivity coverage, and must be checked against hand-worked examples first.
- **Exact work coverage is possible.** Idle has no interval rows.

### 18. Auto-close **V**

**What closes sessions automatically**
- A job every 15 minutes (`backend/src/modules/platform/workday/scheduler.service.ts:355-450`):
  - closes previous-day sessions as `AUTO_CLOSE` at that day's cutoff (default 23:59);
  - can close same-day sessions as `POLICY_AUTO_STOP`;
  - skips sessions with an open meeting.
- `closeStalePreviousDaySessions`, when the person next starts work (`workday.service.ts:342-381`).
- An hourly inactivity job (`scheduler.service.ts:516-555`). **It closes as `LOGGED_OUT` with closureReason `AUTO_LOGOUT_INACTIVE`, not `AUTO_CLOSED`.** **C**

**How to recognise an auto-closed session**
- `status = 'AUTO_CLOSED'`, `autoClosed = true`, `autoClosedAt`, `closureReason` (`workday.service.ts:598-618`).
- There is no "closed by" field.
- **Proposed rule:** "Auto-closed" = `autoClosed = true` **or** `closureReason = 'AUTO_LOGOUT_INACTIVE'`. (D)

**How its minutes are set:** with the normal formula, up to the cutoff. **So a forgotten session counts as work until 23:59.**

**"Unresolved"**
- No such state is stored. **NF**
- `getHistory` derives `NEEDS_REVIEW` when work is over 960 minutes or a past-day session is still open (`workday.service.ts:168-182`).
- This is the only existing "needs review" rule.

### 19. Breaks, meetings, live state, calls

**Break types**
- `BreakLog.breakType` is free text (schema `:870`), and the input is not checked (`workday.controller.ts:94`). **D**
- Values in use: MEETING, CALL and manual breaks. `source` takes MEETING_UNCLASSIFIED, CALL, MANUAL_BREAK, break-from-idle and MEETING_CANCELLED.

**Meetings**
- A `Meeting` table exists (schema `:903-958`). `BreakLog.meetingId` links to it.
- Meeting minutes are inside work minutes and are counted once, as the MEETING break.

**Live state** **V**
- `nowStateOf` gives WORKING / IN_MEETING / ON_BREAK / AWAY / DONE (`workday.definitions.ts:130-150`).
- It is computed again in `team-insights.service.ts:785-789, 919`. **C** Two copies.

**Calls**
- In the workday: a CALL break only.
- In Sales CRM: lead and client call activities (`sales-crm/leads/lead-call-log.service.ts:24-33`).
- Not used in v1.

---

## E · Attendance, leave and approvals

### 20. What the HR Attendance tab reads **V**

**Endpoints:** `GET /hr-analytics/attendance`, `/attendance/daily` (today), `/attendance/monthly` and `/attendance/requests` (`hr-analytics.controller.ts:75-112`).

**Today's status**
- `dailyStatus()` maps the stored `daily_attendance` row (`hr-attendance.compute.ts:711-725`).
- Labels: in, late, on leave, no-show, missing punch-out, off, checking.

**Hours present:** see stop point 6.

**Provisional / final**
- Analytics: provisional while the month is not closed (`compute.ts:567`).
- Monthly view: `final` comes from month close (`:1043`).
- Daily register: only "live = today" (`:746`).

**Does reading write anything?**
- `analytics`, `daily`, `monthly` and `requests` only read (`hr-attendance.service.ts:148-179, 384-442`).
- The monthly report runs inside a read-only transaction (`monthly-attendance-report.service.ts:151-155`).
- Only the monthly **export** writes an audit event.
- **Team can read it without re-evaluating anything**, once stop point 7 is done.

### 21. Approvals a manager can decide today

| Flow | Pending when | Who may decide | Pending list | Where it is decided | Mark |
|---|---|---|---|---|---|
| Ticket review | REVIEW, open round | `viewerCanApprove` (`ticket-access.service.ts:177-209`): QUERY → creator only; self-assigned → the hierarchy approver; otherwise Admin, or a manager or team lead in scope who is not the worker | `GET /tickets?status=REVIEW&filter=actionable-review` (`tickets.service.ts:761-775`) | `/tickets/[id]` | V |
| Ticket creation sign-off | PENDING_APPROVAL with approvalState PENDING | The named `approverId` only (`tickets.service.ts:626-628`) | `GET /tickets/pending-approvals` | `/tickets/[id]` | V |
| Leave | `LeaveStatus.PENDING` | Routed requests: only `routingSnapshot.resolvedApproverId`, not HR or Admin (`leave.service.ts:104-121`). Legacy requests: the approver chain, then HR or Admin (`:122-133`) | `GET /leave` (each row carries `viewerCanApprove`) | `/leave` | V, with a conflict (below) |
| Attendance correction | PENDING, STALE_REVIEW_REQUIRED, legacy MANAGER_APPROVED | `CorrectionAuthorityService`: the person's team lead or manager by hierarchy, plus HR, Admin and Super Admin; never the person themselves (`correction-authority.service.ts:144-174`) | `GET /attendance/regularization/pending?scope=team` | Review queue at `/attendance/admin?tab=reviews`, which goes to `/analytics/hr/attendance#requests` when HR is on (`hr-nav.ts:111-115`) | V |
| Asset request, manager step | status SUBMITTED, `managerId` = me, no manager decision | `request.managerId === user.id` (`asset-tickets.service.ts:301`) | `GET /asset-tickets/manager-pending` | `/my-assets`, and the asset panel on `/tickets/[id]` | V |
| Profile or department change | PENDING_* stages | `currentApproverId`; Admin at the admin step; HR for personal information (`change-requests.service.ts:513-540, 688-690`) | `GET /users/change-requests/pending` | `/admin/approvals` | V |
| Company-only items: transfers, retention, legal hold, F&F, CRM access | Statuses at `review-queue.service.ts:407-430` | Admin or Super Admin, not the maker | `GET /review-queue?scope=company` | Review queue | V |

**Conflict on leave (C):** a leave decision taken in the review queue calls `ensureLeaveReviewer`, which re-routes the request to the person deciding (`review-queue.service.ts:279, 392-396`). So HR and Admin can decide there even where `/leave` would refuse them.

**Comp-off:** not an approval flow. It is a manual grant by HR or Admin (`comp-off.controller.ts:70-71`). **NF**

**There is no single "everything I can decide" endpoint.** Team would call each list for the viewer and count only rows where the viewer may decide.

---

## F · Old analytics

### 22. Endpoints

**`/analytics`** (7 GET routes, JwtAuthGuard only; scope is applied inside the service, `analytics.controller.ts:9-56`). Callers: the `/analytics` screen (`AnalyticsScreen.tsx`) and `productivity-panel.tsx`.

| Route | What it computes |
|---|---|
| `employee{/:id}` | All-time ticket counts |
| `productivity` | Daily ledger split; the **correct rule for tracked and reviewer time** |
| `reviewer` | Reviewer figures |
| `manager` | All-time; scoped by department, not ticket access. **C** |
| `sla` | Loads every completed ticket. **Does not scale to a financial year** |
| `rework` | Rework rate |
| `command-center` | Current and today/week/month counts |

**`/dashboard`** has **6** routes, not 17. The other 11 GETs are the `/home` controller in the same module.

| Route | Called by |
|---|---|
| `overview`, `tickets-by-category`, `workload`, `ticket-trend` | `/analytics` only (`ticket-trend` uses `resolvedAt` only) |
| `activity-feed` | `/profile` and `/users/[id]`, **so it must stay** |
| `tickets-by-department` | Nobody |

**`/home`**: summary, kpis, productivity, team-insights, personal-highlights, carousel, announcements, activity and workspace are all used by Home.
- **Keep every `/home` route, `activity-feed`, and `analytics-period.ts`** (imported by Home).

**Correct enough to reuse:**
- the tracked-time rule (`analytics.service.ts:17-21, 186-192`);
- the reviewer-time rule (`:25-28`, `review-metrics.ts`);
- `TicketTimingService`;
- `calculateWorkdayRuntime`.

**Not to reuse:** the "done" counts that include CLOSED, the `sla` endpoint and the `manager` endpoint.

### 23. Old routes and proposed targets (redirects only in PR 7, only when the target switch is on)

| Old route | Today | Proposed target |
|---|---|---|
| `/analytics` | Ticket analytics; already redirected to HR when `analytics.hrManagement` is on (`hr-nav.ts:121-122`) | W&P → Tickets |
| `/reports` | Redirects to `/analytics` (`(platform)/reports/page.tsx:9`) | W&P → Tickets, in one hop |
| `/insights/tickets` | Insights 04 | W&P → Tickets |
| `/insights/workday` | Insights 03 | W&P → Workday |
| `/insights/people` | Insights 06 | Team |
| `/insights/projects` | Insights 05 | Unchanged (Projects not built) |
| `/team` (My Team) | Redirected to HR People when HR is on (`hr-nav.ts:120`) | **D:** keep HR People, or move to Team |
| `/kanban` | A working board, not a dashboard | Keep as is (ticket back-links depend on it) |

### 24. Indexes (schema and migrations checked; **no query plans run**, no staging access)

| Table | Present | Missing for financial-year queries |
|---|---|---|
| Ticket | status, assignedToId, dueDate, createdAt, departmentId, projectId, (status, assignedToId), (status, departmentId) | `taskTypeId`; the completion stamps `actualCompletedAt` / `closedAt` / `resolvedAt` |
| TicketTimeLog | ticketId, userId, startedAt, workSessionId, (ticketId, endedAt), (userId, endedAt), partial unique running timer | `(userId, startedAt)` |
| ReviewCycleLog | only `(ticketId, cycleNo)`, ticketId, cycleNo | `reviewEndedAt`, `(reviewerId, reviewEndedAt)`, `(assigneeId, reviewEndedAt)`. **The biggest gap** |
| WorkSession | userId, date, status | `(userId, date)` (non-unique) |
| BreakLog | userId, workSessionId, meetingId | `(userId, startAt)` |
| DailyAttendance | unique `(userId, date)`, status, evaluationState | none |
| LeaveRequest | userId, status, startDate, (userId, status) | `(userId, startDate, endDate)` (Team leave dates; small table) |
| TicketHistory | to check in PR 2 | `(field, newValue, changedAt)` if first DONE is used |

- **Proposed:** one add-only migration, `20261209000000_work_analytics_indexes`, holding `CREATE INDEX` statements only. I **WAIT** before it. Query plans: Q9.
- **Grouping by department:** every per-person table groups by the person's **current** department. There is no dated department history, so a transfer moves past hours to the new department. Ticket figures can group by `Ticket.departmentId` instead. **D**

---

## H · Plan

### 25. KPI → source

Fill rates are **not measured** (no database access from here). The read-only queries are in the Appendix.

**Tickets**

| KPI / chart | Source | State | Fill / gap |
|---|---|---|---|
| Hours tracked | TicketTimeLog, ASSIGNEE, countsAsWork, WORK+REWORK, durationSeconds | V | Running timers left out of past totals (D) |
| Tickets finished | First DONE in TicketHistory, else `finishedAt()`; meeting tickets left out | V (history depth unknown) | Query 3 |
| Open now | OPEN+IN_PROGRESS+REVIEW, no meeting tickets (= Kanban) | V | |
| Waiting for review (red when over 2 days) | REVIEW and an open round; age from `reviewStartedAt` | V | |
| Overdue now | `TicketTimingService.isOverdue` | V | Now only; no history |
| Self-approved | Rounds with APPROVED and reviewerId = assigneeId, divided by all APPROVED | V | Rounds before the reviewer was recorded: query 2 |
| Timers over 10 hours | TicketTimeLog durationSeconds > 36,000 (or running > 10 h) | V | |
| Marked "General" | taskType isGlobal and name General | V (rule D) | Query 1 |
| Hours by month / department / work type | same ledger, split by IST day | V | Department = ticket's department (D) |
| Started / finished by month | `actualStartAt` (first IN_PROGRESS) / first DONE | V | `actualStartAt` is not cleared on reopen, as far as I checked; verify in PR 2 |
| Open by status and age | current status, age from `createdAt` | V | |
| Waiting by reviewer | open round `reviewerId`; null until Start Review | V | "Not started" bucket |
| Approvals by month, another person vs self | ReviewCycleLog | V | |
| Time to review with a 2-day line | `reviewEndedAt − reviewStartedAt` | V | |
| Estimate vs actual | `estimatedMinutes` | Not recorded yet | Query 1 |

**Workday**

| KPI / chart | Source | State | Fill / gap |
|---|---|---|---|
| Workday hours | Sum of `totalWorkMinutes` per person-day over all sessions; open sessions use `calculateWorkdayRuntime` | V | |
| Meeting hours | BreakLog MEETING minutes | V | |
| Non-meeting work | Work − meeting (breaks cannot overlap) | V | |
| Break hours | Non-meeting BreakLog minutes (CALL included) | V | |
| Idle hours | Not stored | **Not available yet** | Stop point 5 |
| Active sessions (now) | Sessions not ended (status not LOGGED_OUT or AUTO_CLOSED) | V | |
| Auto-closed | `autoClosed` or AUTO_LOGOUT_INACTIVE | V (rule D) | |
| Needs review (now) | Existing NEEDS_REVIEW rule: over 960 minutes or a past-day session still open | V | |
| Hours by weekday heat map | Session intervals | V | |
| Missing session | Needs a cutoff and a definition of who was expected to work | D | Q6 |

**Productivity**

| KPI | Source | State | Fill / gap |
|---|---|---|---|
| Comparable work hours | Person-days with no unresolved auto-close and a session record | V (rule D) | |
| Matched ticket hours | Overlap of work intervals (minus breaks and meetings) with the union of ASSIGNEE timers | V | Intervals exist; validate against hand-worked cases |
| Work coverage | Matched ÷ comparable, summed in minutes | V | |
| Unmatched work hours | Comparable − matched | V | |
| Days with no ticket work | Comparable days with 0 matched minutes | V | |
| Independently approved | Shared with Tickets self-approval | V | |
| Timer overlap | Overlapping ASSIGNEE/REVIEWER rows | V | Expected 0 after 2 Oct 2026 (unique index) |
| Non-comparable days | Complement of comparable days | V | |

**Team** (all figures are now)

| KPI | Source | State |
|---|---|---|
| Team members | `visibleUserIds` without Testing | V |
| In today, On leave | HR daily register (stop point 7) | V after the shared edit |
| Active workdays | Workday active sessions | V |
| Overdue work | Tickets overdue now | V |
| Review over 2 days | Tickets rule | V |
| My ticket reviews | Actionable-review list for the viewer | V |
| My leave approvals | `GET /leave` rows where `viewerCanApprove` | V (C: review-queue re-route) |

### 26. PR list, adjusted

**PR 1 — Foundations**
- New: switches `analytics.workProductivity` (+ `.tickets`, `.workday`, `.productivity`) and `analytics.team`. Leave out `.projects` if Q1 = no.
- New: nav items and empty shells.
- Move the Testing exclusion to `common/` (shared-file edit).
- New: shared CSV helper; definitions file built from the Insights rules this report keeps, with tests.
- New: endpoint skeletons under `/work-analytics/*` and `/team-analytics/*` (both free), with role and scope tests for all 7 viewer types.
- New: fixture-route plumbing and the committed pixel-diff script.
- New: the index migration, **only on your go**.
- **Edits to existing files:**
  - `feature-flags.definitions.ts`, `feature-flags.dto.ts`
  - `hr-api.ts` (type)
  - `sidebar.tsx`
  - `hr-scope.service.ts` (import)

**PR 2 — Tickets.** Four views, reconciled with the Kanban (Open) and the export (hours) by ticket ids. Needs `wp-tickets.html`.

**PR 3 — Workday.** Needs `wp-workday.html`.

**PR 4 — Team.**
- Shared edit: export `HrAttendanceService` and add one public method that takes a scope.
- Reads the Tickets and Workday services.
- Needs `team.html`.

**PR 5 — Productivity.** Interval matching, validated against hand-worked examples. Needs `wp-productivity.html`.

**PR 6 — Projects.** Dropped (recommendation).

**PR 7 — Redirects and retirement**
- Change `retiredRedirectTarget` so `/analytics`, `/reports` and `/insights/{tickets,workday,people}` go to the new tabs when their switch is on.
- Keep `/api/analytics`, `/dashboard/activity-feed` and all `/home` routes.

### 27. Questions for you (my recommendation first)

| # | Question | Recommendation |
|---|---|---|
| Q1 | Projects tab? | **Not now.** Its numbers are browser-only and contradict project status. Revisit after moving the formulas to the server. |
| Q2 | Which tickets count? | Count TASK, QUERY and HELP together, **excluding meeting tickets and PENDING_APPROVAL**, with a "Kind" filter. |
| Q3 | Finished date? | First DONE from history, else `finishedAt()`. CLOSED after DONE counts as finished; CLOSED without DONE counts as cancelled. |
| Q4 | Company scope: include leavers' past work (as HR People does) or follow `visibleUserIds` (active only)? | **Include leavers** on company views for past periods, so totals don't shrink when someone leaves. Live "now" figures stay active-only. |
| Q5 | Idle hours? | "Not available yet"; no event-based estimate. |
| Q6 | "Missing session" cutoff? | A person marked in by attendance, with no workday session by 23:59 IST. Shown the next day. |
| Q7 | Auto-closed? | Both `autoClosed` and AUTO_LOGOUT_INACTIVE count. Their hours are shown apart and left out of coverage. |
| Q8 | Hours present wording? | Keep HR's figure (stored worked minutes); reword the dictionary entry. |
| Q9 | Indexes and query plans? | Approve the add-only migration name above. You run `EXPLAIN` on staging, or I time the queries on local synthetic data of staging size. |
| Q10 | The 11 KPI branches from early November? | Abandon them (leave the branches; take nothing from them). Their rules are covered by the definitions file. |
| Q11 | Can HR-flagged users see W&P and Team? | Today HR gets company scope from `visibleUserIds`. **Recommend no for W&P, yes for Team (company view)**. Your call. |
| Q12 | Department for per-person hours? | The person's current department; footnote it. Ticket counts use the ticket's department. |
| Q13 | Approvals in Team v1? | Ticket reviews, ticket creation sign-off, leave, attendance corrections and the asset manager step (all verified). Admins also get a count of company-only items, linking to the review queue. |
| Q14 | `/team` (My Team) redirect? | Keep it pointing at HR People until the Team tab is signed off, then switch it to Team in PR 7. |
| Q15 | Running timers in "Hours tracked"? | Leave them out of past totals; they appear only as the live long-timer tile. |

---

## Appendix · read-only queries for fill rates (for you to run on staging; none was run)

```sql
-- 1. Tickets: estimate, description, project, "General"; meeting tickets excluded
SELECT count(*) AS tickets,
       count(*) FILTER (WHERE t."estimatedMinutes" > 0)                         AS with_estimate,
       count(*) FILTER (WHERE coalesce(trim(t.description),'') = '')            AS no_description,
       count(*) FILTER (WHERE t."projectId" IS NOT NULL)                        AS with_project,
       count(*) FILTER (WHERE tt."isGlobal" AND tt.name = 'General')            AS general
FROM tickets t
LEFT JOIN task_types tt ON tt.id = t."taskTypeId"
WHERE NOT EXISTS (SELECT 1 FROM meetings m WHERE m."ticketId" = t.id);

-- 2. Review rounds: reviewer and assignee recorded
SELECT count(*) AS rounds,
       count(*) FILTER (WHERE "reviewerId" IS NULL AND decision IS NOT NULL) AS decided_no_reviewer,
       count(*) FILTER (WHERE "assigneeId" IS NULL)                          AS no_assignee
FROM review_cycle_logs;

-- 3. How far back status history goes
SELECT min("changedAt"), count(*) FROM ticket_history WHERE field = 'status';
```

The table names are checked against the Prisma `@@map` names: tickets, task_types, meetings, review_cycle_logs, ticket_history.
