# Insights dashboards: approval sheet

This sheet lists every rule and "Needs attention" threshold on the ten insights dashboards that you have not yet approved. The ten dashboards are always on, as tabs of the Insights page (owner decision, 24 Nov 2026: the per-dashboard switches were removed). Who sees each tab is decided by role only, on the server. To answer, mark each row **Approve**, **Change** (write the new rule or number) or **Reject**. A row you reject keeps the behaviour described in "If you say no". Where the docs and the code disagreed, this sheet follows the code (see the note at the end).

> **Two different "My attendance" pages.** The insights view at `/insights/attendance/me` belongs to the Insights page (the Attendance tab, about the reader only). It is separate from the existing My Attendance page at `/attendance`. That page is untouched by this work and keeps everything it shows today.

Roles in this sheet: **Admin** (includes Super admin), **HR** (a flag on a person of any role), **Manager**, **Team lead**, **Employee** (includes interns).

## Already approved (no answer needed)

- Ticket hours = Elapsed Hours from the assignee's work timer logs.
- Tickets are linked to projects by the ticket's own project field.
- Empty groups are shown as "No project", "No department", "No type" and so on, never dropped.
- A timer running for more than 10 hours is "long-running".
- A long-running timer is counted only on a day inside the hours being shown.
- Working days with no stored record count as expected, never as absent.
- The dashboards are always on, controlled only by roles; the switches page, API and defaults were removed (24 Nov 2026).
- Attendance, and Leave's day-record parts, read the stored day records in every processing mode (the same rows the attendance console counts). Days with no record are "Not evaluated", and "N of M days have a record" sits next to every rate and percentage (24 Nov 2026).
- People: Headcount and On Probation are never marked "Needs attention"; those two checks moved to Data Health, People Missing Details (24 Nov 2026).
- Data Health: People Missing Details also lists "no probation status", and is marked when anyone has no joining date, no probation status, or sign-in off with no end date (24 Nov 2026).
- Assets: "Held by Leavers" is its own card and carries the leavers flag; Assigned is never marked for it. It replaces the Monthly Rent card; rent per month stays on Rent by Month (24 Nov 2026).
- Rework Rate is shown with one decimal.
- Sales drops the count of follow-ups whose date is not written clearly.
- Active Projects = projects with a member among the people the reader can see (old rule, on Accounts and Projects and on Business Overview).
- The old overview endpoints are deleted.
- `leaveLeftFor` is deleted.
- **Every "Needs attention" threshold on this sheet is approved as a starting point (owner decision, 25 Nov 2026). They are reviewed after one month of real use, on or after 25 Dec 2026.** Each threshold row below is marked so.

## 01 Attendance

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Present | Marks the Present card when too few people came in. | Present is under 80% of expected. | Admin, HR, Manager, Team lead; Employee (own only) | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N9 |
| Needs attention: Late | Marks the Late card when lateness is high. | Late is over 10% of present. | Admin, HR, Manager, Team lead; Employee (own only) | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N9 |
| Needs attention: Absent | Marks the Absent card when absence is high. | Absent is over 5% of expected. | Admin, HR, Manager, Team lead; Employee (own only) | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N9 |
| Needs attention: Pending Approvals | Marks the card when the approval backlog is large. | More than 10 waiting. | Admin, HR, Manager, Team lead; Employee (own only) | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N9 |
| Needs attention: Present vs Expected by Department | Marks the chart when a department is short. | Any department under 80% of its expected. | Admin, HR, Manager, Team lead; Employee (own only) | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N9 |
| Needs attention: Pending Approvals by Department | Marks the chart when one department has a backlog. | Any department with more than 5 waiting (fix requests plus forgotten punch-outs). | Admin, HR, Manager, Team lead; Employee (own only) | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N9 |
| Employees can open Attendance | Employees and interns may open the Attendance dashboard. | They see only their own numbers; team and company views are not offered. | Employee | Employees could not open the dashboard at all. | Approve. | N7 |
| Insights "My attendance" view | Any reader can see their own numbers in the dashboard layout. | `/insights/attendance/me` shows the six cards and six charts about the reader only, whatever their role. | Admin, HR, Manager, Team lead, Employee | No personal view inside insights; the existing `/attendance` page is unaffected either way. | Approve. | N7 |
| What the insights "My attendance" view no longer shows | The insights view dropped four items the earlier insights version had. | No punch-in time, month calendar, comp-off credits or requests asked; only the six cards and charts. (Verified: the service no longer reads comp-off and the old `me` endpoint is gone.) | Admin, HR, Manager, Team lead, Employee | You would ask for these four to be added back to the insights view. | Approve: all four are still on the existing My Attendance page at `/attendance`. | N11 |
| "In" (Present) | Who counts as having come in. | A punch-in on a day stored as Present, Late, Late excused, Half day or Missing punch. | Admin, HR, Manager, Team lead; Employee (own only) | "—" on Present until a rule is agreed. | Approve. | A1 |
| "Late" | Who counts as late. | Late minutes above zero on an "In" day, even if the lateness was excused. | Admin, HR, Manager, Team lead; Employee (own only) | "—" on Late. | Approve with change if excused lateness should not count. | A2 |
| "On leave" | Which days count as leave. | Approved leave only; a half day counts 0.5; emergency leave still waiting for approval is not leave. | Admin, HR, Manager, Team lead; Employee (own only) | "—" on On Leave. | Approve. | A3 |
| "Absent" | Which days count as missed. | A settled absent day, or a day made unpaid for an unreported absence; past days only. | Admin, HR, Manager, Team lead; Employee (own only) | "—" on Absent. | Approve. | A4 |
| Pending Approvals | What the approval backlog counts. | Open attendance fix requests (HR and Admin do not count their own) plus this month's forgotten punch-outs still to check; always "as of now". | Admin, HR, Manager, Team lead; Employee (own only) | "—" on Pending Approvals. | Approve. | A7, N6 |
| Working days come from the company calendar | Which calendar decides a working day. | The company default calendar; a person's own holiday calendar is not used. If the calendar cannot be read, the affected numbers show "—". | Admin, HR, Manager, Team lead; Employee (own only) | You would need per-person calendars built first. | Approve with change only if many people have their own calendar. | A6 |
| Avg Hours Worked on Today | Today is still open, so it has no finished hours. | On Today: yesterday's closed days. Longer periods: every closed day in the period. | Admin, HR, Manager, Team lead; Employee (own only) | "—" on Today. | Approve. | N3 |
| Avg Hours vs Late Arrivals by Department on Today | A single open day has no closed hours to chart. | On Today the chart covers the reporting week up to today. | Admin, HR, Manager, Team lead; Employee (own only) | An empty chart on Today. | Approve. | N5 |

## 02 Leave

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: On Leave Today | Marks the card when many people are off today. | Over 20% of active headcount in view. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Pending Requests | Marks the card when a request has waited too long. | The oldest request has waited more than 3 company days. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Unpaid Days | Marks the card when much leave is unpaid. | Unpaid days over 25% of paid plus unpaid days. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Off Next Week | Marks the card when many people are off next week. | Over 20% of active headcount in view. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Avg Approval Time | Marks the card when approvals are slow. | Over 48 hours. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Paid vs Unpaid by Department | Marks the chart when one department has much unpaid leave. | Any department's unpaid days over 25% of its leave days. | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Approval Time Trend | Marks the chart when the latest month was slow. | The latest month with approvals averages over 48 hours. | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| Needs attention: Pending Requests by Department | Marks the chart when one department has an old request. | Any department with a request waiting more than 3 days. | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | LN9 |
| "Now" figures vs period figures | Some cards ignore the Period filter. | On Leave Today, Pending Requests and Off Next Week are always as of today; Leave Days, Unpaid Days and Avg Approval Time follow the Period filter. | Admin, HR, Manager, Team lead | All six would follow the period, which makes no sense for a backlog. | Approve. | LN2 |
| No "Today" period | The Period filter has no Today choice. | Choices: This week, This month (default), Last month, This year. | Admin, HR, Manager, Team lead | A Today choice whose leave-day cards are always empty (only past days are counted). | Approve. | LN3 |
| Avg Approval Time | A new measure of how fast leave is approved. | For requests approved in the period: average of approval time minus request time, in hours (days when over a day). Requests with no approval time are left out. | Admin, HR, Manager, Team lead | "—" on the card and an empty Approval Time Trend. | Approve. | LN4 |
| Leave Days and Unpaid Days | Where leave days come from. | Stored attendance day records of past days (up to yesterday). Approved leave not yet settled is in neither. "—" when attendance processing is not official. | Admin, HR, Manager, Team lead | "—" on both cards. | Approve. | L7, LN2 |
| Kinds of leave (Leave Days by Type) | How a request is put into one kind. | First match wins: Unpaid, Comp off, Half day, Emergency, Planned. A request that cannot be measured yet is left out and counted under the chart. | Admin, HR, Manager, Team lead | An empty Leave Days by Type chart. | Approve. | L8, LN6 |
| Who a request waits for | How Pending Requests by Department is split. | Proof if proof is still owed, else HR if at the HR step, else the manager. | Admin, HR, Manager, Team lead | One unsplit bar per department. | Approve. | L5 |
| Reader's own requests | HR and Admin do not see their own requests as waiting. | In the company view the reader's own pending requests are left out. | Admin, HR | Their own requests would be in their backlog. | Approve. | L4 |
| Leave and Attendance disagree on "approved" | One-step approvals count as leave here but not on Attendance. | Leave counts every approved request; Attendance needs the approval chain finished. The Leave page shows "N approved requests are still at a review step and may not show in Attendance yet". | Admin, HR, Manager, Team lead | The same as now; this is existing leave behaviour. | Approve the note; separately decide whether one-step approvals should finish the chain (a change to the leave module). | FU6 |

## 10 Data Health

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Tickets Missing Fields | Marks the card when many open tickets are incomplete. | Over 10% of open tickets. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Self-approvals | Marks the card when someone approved their own ticket. | More than 0. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Timers Over 10 Hours | Marks the card when a forgotten timer is running. | More than 0. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Reviews Over 2 Days | Marks the card when slow reviews pile up. | More than 5. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: People Missing Details | Marks the card when many profiles are incomplete, or anyone is missing from headcount checks. | More than 10 people; or anyone with no joining date, no probation status, or sign-in off with no end date (that part approved 24 Nov 2026, moved from People). | Admin, HR | The card marked only above 10 people. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Months Not Closed | Marks the card when month close falls behind. | More than 1 ended month not closed (the last one may still be closing). | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Issues by Department and Type | Marks the chart when one department has many issues. | A department with more than 20 issues. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Open Issues Trend | Marks the chart when open issues went up. | The last month-end point is higher than the one before (any rise, even 1). | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Needs attention: Self-approvals by Department | Marks the chart when one department self-approves often. | A department with more than 2. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | HN9 |
| Required ticket fields | What an open ticket must carry. | An assignee (main or shared), a department, a work type and an estimate. A project is not required. | Admin, HR | "—" on Tickets Missing Fields. | Approve as a starting point; drop "estimate" if many ticket kinds never get one. | HN4 |
| Review wait of 2 days | When a pending review counts as slow. | Waiting more than 2 days since the review started (else the ticket's review start, else its submit time). Exactly 2 days is not slow. | Admin, HR | "—" on Reviews Over 2 Days. | Approve as a starting point; review after one month of real data. | HN7 |
| Ticket owner | Whose ticket it is, for scope and department. | The assignee; when there is none, the creator. | Admin, HR | Unassigned tickets would belong to no one and drop out of department views. | Approve. | HN3 |
| Self-approval | What counts as approving your own work. | The reviewer of the ticket's latest review cycle is that cycle's assignee (else the ticket's assignee), dated in the chosen year. | Admin, HR | "—" on Self-approvals. | Approve. | HN5 |
| Open Issues Trend contents | Which issues the trend can draw. | Only long timers and slow reviews (the only ones with a history); the current month uses today's values. | Admin, HR | An empty trend chart. | Approve. | HN8 |
| "No manager" includes admins | Who is listed as missing a manager. | Anyone with no reporting line, including admins and the top of the tree, unless a company-wide manager is assigned. | Admin, HR | The same; admins would need a rule to be left out. | Approve with change: leave out Admin and Super admin. | H4 |
| Sign-in off with no end date | People whose status is unclear. | Counted as "missing details" with the reason "Sign-in off, no end date" (the same people People leaves out of headcount). | Admin, HR | These people would be silently missing from both pages. | Approve. | FU3 |
| Months Not Closed | Which months are counted. | Ended months of the chosen year whose close is not final; the current month is not counted. | Admin, HR | "—" on the card. | Approve. | H10 |

## 04 Work and Output

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Total Hours | Marks the card when hours include a forgotten timer. | At least 1 long-running timer (over 10 hours, already approved) in the hours shown. | Admin, HR, Manager, Team lead | The sub-label "includes N long-running timers" but no mark. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | W10 |
| Needs attention: Pending Approval | Marks the card when reviews pile up. | More than 10 tickets waiting. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | W10 |
| Needs attention: Rework Rate | Marks the card when much finished work was sent back. | Over 20% of completed tickets, and at least 5 completed. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | W10 |
| Rework Rate source | Where "sent back" comes from. | The stored ticket rework count (goes up by one on each reviewer send-back; an owner withdrawing their own submission does not count). "—" with no completed tickets. | Admin, HR, Manager, Team lead | "—" on Rework Rate. | Approve: it is a real stored field, written by the ticket flow. | W6 |
| Hours placed in a period | Which period a timer's hours belong to. | The company day the timer started; a timer crossing midnight or a month end is not split. | Admin, HR, Manager, Team lead | A period total cannot be shown without some placement rule. | Approve. | W3 |
| "Completed" ticket | What counts as finished work. | Done, or Closed after being Done first. A ticket closed straight from open work counts as cancelled. | Admin, HR, Manager, Team lead | Cancelled work would count as finished. | Approve. | T3 |
| Whose tickets | Which tickets a reader sees. | The main owner's; HR and Admin also see tickets nobody owns. Shared assignees, creators and watchers do not bring a ticket into view. | Admin, HR, Manager, Team lead | You would need another rule. | Approve. | T1, W5 |
| Hours by Work Type | How the donut is grouped. | The ticket's task type; the 5 biggest keep their slice, the rest fold into "Other types"; "No type" always has its own slice. | Admin, HR, Manager, Team lead | Every type as its own slice. | Approve. | W7 |
| Hours by Month | Which months the chart covers. | The financial year (April to March) holding the period; months not reached yet are empty. | Admin, HR, Manager, Team lead | Only the months of the period. | Approve. | W9 |

## 06 People

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Left | Marks the card when the company shrank in the period. | More people left than joined. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NP6 |
| Needs attention: Serving Notice | Marks the card when many are leaving. | Over 5% of headcount. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NP6 |
| Needs attention: Headcount by Department | Marks the chart when people have no department. | "No department" has anyone. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NP6 |
| Needs attention: Staff Type by Department | Marks the chart when people have no staff type. | "No type" has anyone. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NP6 |
| Needs attention: Headcount Trend | Marks the chart on a sharp drop. | The latest counted month end is down more than 5% from the month before. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NP6 |
| "Left" | When a leaver is counted. | Last working days in the period; for a period still running, only days before today (someone whose last day is today is still here). | Admin, HR | You would need another rule. | Approve. | NP2, P4 |
| Today-only cards | Cards with no stored history. | On Probation, Serving Notice, Headcount by Department and Staff Type by Department are counted only when the period reaches today; otherwise "—" with "Today only". | Admin, HR | Numbers for past periods that would be guesses. | Approve. | NP3 |
| "No type" | Empty employment type. | Shown as "No type" (the earlier page said "Not set"). | Admin, HR | "Not set". | Approve. | NP5 |
| Sign-in off with no end date | People whose status cannot be told. | Left out of headcount everywhere and counted aside under the Headcount card. | Admin, HR | They would count as working, which may be wrong. | Approve; the real fix is for archive to close the employment period. | P3 |
| "Works here" | Who is counted as employed on a day. | An employment period covers the day (else profile joining to last working date). People with neither are left out and counted aside. | Admin, HR | You would need another rule. | Approve. | P1 |
| Accounts cards not replaced by projects | "People on 3+ Accounts" and "Accounts vs Hours by Person". | Shown as "Not available yet"; projects are not used in place of accounts. | Admin, HR | The same. | Approve; say if "account" was meant as "project". | NP7 |

## 03 Workday

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Avg Hours Tracked | Marks the card when tracked hours include a forgotten timer. | At least 1 long-running timer (over 10 hours) among the tracked rows shown. | Admin, HR, Manager, Team lead | The sub-label but no mark. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | WN9 |
| Needs attention: Untracked Hours | Marks the card when much work time has no ticket timer. | Over 40% of present hours on the same days. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | WN9 |
| Needs attention: Sessions Not Closed | Marks the card when people often forget to end their day. | Over 10% of days started in the same span. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | WN9 |
| Needs attention: Present vs Tracked by Department | Marks the chart when a department tracks little. | A department tracks under 50% of its present hours. | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | WN9 |
| Needs attention: Sessions Not Closed by Department | Marks the chart when one department forgets often. | A department with more than 3. | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | WN9 |
| Counted days | Which days the hour figures use. | Days on which every session was closed by the person; open days and days the system closed are left out and counted aside. | Admin, HR, Manager, Team lead | Averages that include system cut-off times, not real stop times. | Approve. | WN3, W4 |
| Untracked Hours | Work time with no ticket timer. | Per counted day: present minus tracked, never below zero, added up. | Admin, HR, Manager, Team lead | "—" on the card. | Approve; note meetings without a timer count as untracked. | WN3 |
| Where the Day Goes | How a counted day is split. | Tracked (capped at present), meetings, other untracked time, breaks; the four add up to present plus breaks. | Admin, HR, Manager, Team lead | An empty chart. | Approve. | WN7 |
| Working Now / On Break | "Right now" figures. | Shown only while the period includes today; otherwise "—". | Admin, HR, Manager, Team lead | Today's live figures under a past period. | Approve. | WN5 |
| Tracked hours placed by start day | Which day a ticket timer belongs to. | The person on the timer and the company day the timer started. | Admin, HR, Manager, Team lead | You would need another placement rule. | Approve. | WN2 |
| Present time includes meetings | What "present" means. | Work time from start to end minus non-meeting breaks, so meetings and idle time are included. | Admin, HR, Manager, Team lead | You would need another rule. | Approve. | W1 |
| Meetings come from break records | Where meeting time comes from. | Break records marked "meeting"; cancelled meetings count as work; the Meetings table is not read. | Admin, HR, Manager, Team lead | No meeting split in Where the Day Goes. | Approve. | W2 |
| "Forgot to end the day" includes the stop-time close | What counts as a session not closed. | The day's last session was closed by the system, at day end or at the company stop time; archive is not counted. | Admin, HR, Manager, Team lead | Only day-end closes would count. | Approve, unless the company stop time is meant to end everyone's day. | W3 |

## 05 Accounts and Projects

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Total Hours | Marks the card when hours include a forgotten timer. | At least 1 long-running timer (over 10 hours) in the hours shown. | Admin, HR, Manager, Team lead | The sub-label but no mark. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | P11 |
| Needs attention: Unassigned Hours | Marks the card when most hours are on tickets with no project. | 50% or more of Total Hours. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | P11 |
| Needs attention: Projects Behind | Marks the card when many projects are late. | 25% or more of active projects. | Admin, HR, Manager, Team lead | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | P11 |
| Needs attention: Hours by Department and Account | Marks the chart when hours have no department. | Any hours in "No department". | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | P11 |
| Needs attention: Projects Behind by Department | Marks the chart when one department is mostly late. | A department with 50% or more of its active projects behind. | Admin, HR, Manager, Team lead | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | P11 |
| Charts 1 and 3 split by project | Charts titled "…and Account" without accounts. | Hours split into "In a project" and "No project"; the subtitle says accounts are not available yet. | Admin, HR, Manager, Team lead | Both cards as "Not available yet". | Approve with change: retitle both "…and Project" until accounts exist. | P3 |
| Unassigned Hours | Hours on tickets with no project. | Total Hours rows whose ticket has no project; the "No project" group of charts 1 and 3. | Admin, HR, Manager, Team lead | "—" on the card. | Approve. | P6 |
| Hours placed by start day | Which period a timer's hours belong to. | Counted whole on the company day the timer started; not split. | Admin, HR, Manager, Team lead | You would need another placement rule. | Approve (same rule as Work and Output). | P4 |
| Active Projects Trend | Active projects over time. | Projects active today whose start (or creation) day is on or before each point; a project finished or paused since is not in earlier points. | Admin, HR, Manager, Team lead | An empty trend chart. | Approve with change: label it "based on today's status" (no status history is stored). | P8 |
| Running and Behind | What "active" and "behind" mean. | Running = status Active and started; Behind = running with an overdue open ticket or a planned end that has passed. | Admin, HR, Manager, Team lead | "—" on Active Projects and Projects Behind. | Approve. | J2, J6 |

## 07 Assets

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Held by Leavers | Marks the card when leavers still hold items. | More than 0 items with someone who has left. (The card and moving the flag off Assigned were approved 24 Nov 2026; this row is the threshold.) | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | AN7 |
| Needs attention: In Repair | Marks the card when a repair drags on. | Any item in repair more than 30 days. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | AN7 |
| Needs attention: Pending Requests | Marks the card when a request waits too long. | Any request waiting more than 7 days. | Admin, HR | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | AN7 |
| Needs attention: Rent by Month | Marks the chart when any past month has unpaid rent. | Any month before this one in the shown year has more than 0 records not marked paid. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | AN7 |
| Needs attention: Assets by Status | Marks the chart when items need review. | More than 0 items need review. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | AN7 |
| Needs attention: Assets in Repair by Department | Marks the chart when one group has many repairs. | Any group with more than 3 items in repair. | Admin, HR | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | AN7 |
| Department or person view | What a narrowed view counts. | Only items handed out to linked people in the view; Spare shows "—" ("Whole company only") and Rent by Month is not shown; In Repair counts in-repair items those people hold. Replaces the earlier rule where Total and In Repair showed "—". | Admin, HR | Total Assets and In Repair as "—" in any narrowed view (old rule). | Approve. | AN2, S4 |
| "Being returned" counts as Assigned | Where an item marked return-pending sits. | With people (Assigned). | Admin, HR | These items would be "Needs review". | Approve. | S2 |
| Holder matched by exact ID only | How a holder is linked to a person. | By user ID or employee code only; a typed name or unknown ID is "Holder not in Apex" and needs a check. No name matching. | Admin, HR | Guessed links by name, which can be wrong. | Approve; this may differ from the Inventory screen, which guesses by name. | S3 |
| Rent for a month (Rent by Month) | Which rent counts for a month. | The sum of rent records for that month, paid or not; a gap with no records. | Admin, HR | Paid rent only. | Approve. | S5 |
| Groups never dropped | How unheld items are grouped. | Each department, "No department", "Holder not in Apex", "Unassigned"; groups add up to Total Assets. | Admin, HR | Unheld items missing from the department chart. | Approve. | AN3 |
| Pending Requests | Which requests are waiting. | Status Submitted only; Approved is not waiting. | Admin, HR | You would need another rule. | Approve. | S7 |

## 08 Sales

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Follow-ups Due | Marks the card when one person is overloaded today. | One owner has more than 15 follow-ups set for today. | Admin | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N6 (Sales) |
| Needs attention: Leads by Source | Marks the chart when sources are not recorded. | Over 25% of new leads have no source. | Admin | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N6 (Sales) |
| Needs attention: Leads and Deals Won by Owner | Marks the chart when leavers own new leads. | More than 0 new leads in the period owned by someone who has left. | Admin | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | N6 (Sales) |
| New Leads follows the Period filter | Which leads count as new. | Leads saved in the chosen period (Today, This week, This month, Last month, This year), not only this month. | Admin | New Leads always "this month". | Approve. | N2 (Sales) |
| "Other sources" folding | How the source donut is kept readable. | At most 6 slices; the smallest named sources are added up as "Other sources"; "No source" always keeps its own slice. | Admin | Every source as its own slice. | Approve. | N5 (Sales) |
| Follow-ups Due | Which follow-ups count for today. | Pending follow-ups dated exactly today; one already made today still counts (nothing can mark it done). | Admin | "—" on the card. | Approve. | C4 |
| Only leads saved in Apex | Where leads come from. | Stored leads only; while the leads backend switch is off, the screen keeps leads in the browser and this page shows 0. | Admin | The same. | Approve; switch the leads backend on before using this page. | C1 |
| Department filter by lead owner | How a department narrows leads. | Leads whose owner is in the department; "No department" is offered when an owner has none. | Admin | Leads by the lead's stored department, which goes stale when an owner moves. | Approve. | C8 |

## 09 Business Overview

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| Needs attention: Total Hours | Marks the card when hours include a forgotten timer. | At least 1 long-running timer (over 10 hours) in the hours shown. | Admin | The sub-label but no mark. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NB9-7 |
| Needs attention: Pending Approval | Marks the card when a review waits too long. | Any one has waited more than 2 days. | Admin | The card, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NB9-7 |
| Needs attention: Pending Approval by Department | Marks the chart when a department has an old review. | Any department with one waiting more than 2 days. | Admin | The chart, never marked. | **Approved 25 Nov 2026 as a starting point; review after one month of real use.** | NB9-7 |
| Total Hours placed by start day | Which period a timer's hours belong to. | Counted on the company day the timer started; a running timer started before the period is not counted. | Admin | You would need another placement rule. | Approve (same rule as Work and Output). | NB9-3 |
| Pending Approval waiting time | From when a review is "waiting". | The latest review cycle's start, else the ticket's review start, else its submit time. | Admin | No wait-based flag. | Approve. | NB9-4, NB9-7 |
| Pending Approval by Department grouping | Which department a pending ticket belongs to. | The owner's department; a ticket nobody owns goes to the ticket's own department; empty = "No department". | Admin | Unowned tickets in "No department". | Approve. | NB9-4 |

## Who can open each dashboard

From `mayRead` in `insights-dashboards.ts`, enforced on the server (403). There are no switches.

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| 01 Attendance | Open to everyone. | Admin, HR, Manager and Team lead see their scope; Employees see only themselves. | Admin, HR, Manager, Team lead, Employee | Employees refused. | Approve. | F3, N7 |
| 02 Leave | Team leads and above. | Employees get "not allowed". | Admin, HR, Manager, Team lead | You name the roles. | Approve. | F3, LN10 |
| 10 Data Health | HR and admin only. | Managers, Team leads and Employees get "not allowed". | Admin, HR | You name the roles. | Approve. | F3, HN2 |
| 04 Work and Output | Team leads and above. | Employees get "not allowed". | Admin, HR, Manager, Team lead | You name the roles. | Approve. | F3, W11 |
| 06 People | HR and admin only. | Managers, Team leads and Employees get "not allowed". | Admin, HR | You name the roles. | Approve; keep HR-only (it holds exits and probation). | F3, NP8 |
| 03 Workday | Team leads and above. | Employees get "not allowed". | Admin, HR, Manager, Team lead | You name the roles. | Approve. | F3, WN10 |
| 05 Accounts and Projects | Team leads and above. | Employees get "not allowed". | Admin, HR, Manager, Team lead | You name the roles. | Approve. | F3 |
| 07 Assets | HR and admin only. | Managers, Team leads and Employees get "not allowed". | Admin, HR | You name the roles. | Approve. | F3, AN8 |
| 08 Sales | Admin only. | HR without an admin role also gets "not allowed". | Admin | You name the roles. | Approve. | F3, C7 |
| 09 Business Overview | Admin only. | HR without an admin role also gets "not allowed". | Admin | You name the roles. | Approve. | F3, Y3 |
| What HR and Admin see inside a dashboard | The company view. | Every non-system person of any role, admins included, and people who left (for the days they worked). An admin's top-bar department narrows it to that department's members, its managers and the admin. | Admin, HR | Admins and mid-period leavers would vanish from counts. | Approve. | F4, F5 |
| What Managers and Team leads see inside a dashboard | The team view. | People below them in the reporting line as it is today, active people only; the page says "Shows your team as it is today". | Manager, Team lead | You would need another team rule. | Approve. | F6 |

## Design exceptions

| Item | What it is (one plain sentence) | Proposed rule or threshold (exact) | Who can see it (roles) | If you say no, readers would see… | Recommendation | Ref |
|---|---|---|---|---|---|---|
| 10px department axis labels | The one exception to the 11.5px smallest text size. | A department axis label whose single word does not fit is shrunk in 0.5px steps down to 10px before it is split with a hyphen. | Everyone who can open a dashboard with a department chart | Long department names split mid-word at 11.5px. | Approve (the kit doc records it as your instruction; this confirms it in writing). | NIGHT_BLUE_KIT |

## Owner's decisions

- Date:
- Decided by:
- Rows approved as written:
- Rows changed (Ref and new rule):
- Rows rejected (Ref):
- Notes:

## Note: where the docs and the code disagree (this sheet follows the code)

- Sales: DECISIONS says "No department" is not a Department filter choice; the code offers it when an owner has none.
- Accounts and Projects: DECISIONS says the Department filter has no "No department" choice; the code offers it.
- People and Leave: DECISIONS gives the "No department" filter value as `no-department`; the code uses the shared value `none`.
- Leave: DECISIONS says `leaveLeftFor` stays; the code has deleted it (already approved).
- Assets, Data Health, Accounts and Projects: DECISIONS says the old overview endpoints stay; the code has deleted them (already approved).
- Sales: DECISIONS says follow-ups with an unclear date are counted aside; the code no longer counts them (already approved).
