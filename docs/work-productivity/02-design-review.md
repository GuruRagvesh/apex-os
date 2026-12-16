# Work and Productivity + Team: the four designs against Step 0 (9 Dec 2026)

The owner added four designs on 9 Dec 2026. Their "To confirm" items are answered here from `01-step0-discovery.md` (section numbers in brackets). These are answers from the code, not new rules. Where an answer changes a design, the change is listed under the PR that builds the page.

| File | Folder | Built in |
|---|---|---|
| `wp-tickets.html` | `docs/design/work-productivity/` | PR 2 |
| `wp-workday.html` | `docs/design/work-productivity/` | PR 3 |
| `team.html` | `docs/design/team/` | PR 4 |
| `wp-productivity.html` | `docs/design/work-productivity/` | PR 5 |

The designs use sample names in the form "First L." and the departments "QC Team", "Retail Business" and "Social Media Marketing". The page fixtures in the code use their own made-up names and "Department A/B/C".

## Answers to the designer's seven items

**1. Workday states, break types, auto-close, "confirmed"** [16, 18, 19]
- A session's status is free text. The values in use are LOGGED_IN, WORKING, ON_BREAK, IDLE, LOGGED_OUT and AUTO_CLOSED.
- A person-day can have several sessions, so every daily figure adds them up.
- Break types are free text: MEETING, CALL and manual breaks.
- Auto-closed (Q7) = `autoClosed = true` (the midnight and policy close) **or** `closureReason = 'AUTO_LOGOUT_INACTIVE'` (the inactivity logout, stored as LOGGED_OUT).
- **"Confirmed" does not exist.** Nobody confirms an auto-closed workday today, and no field records it.
  - So "auto-closed, not confirmed" can only mean "auto-closed", until a confirm step is built.
  - PR 3 and PR 5 show "Auto-closed" without "not confirmed". Their hours are shown apart (Q7).

**2. Meetings inside work minutes** [16, 17]
- Yes. Stored work minutes = end − start of work − non-meeting break minutes, so meetings are inside work.
- A CALL break is a break, not a meeting.
- A person has only one open break at a time, so work, meetings and breaks never overlap, and the split chart is exact:
  - non-meeting work = work − meeting minutes;
  - breaks sit outside work.

**3. "Still open" and "wrong times"** [18]
- The only stored rule is the workday history's NEEDS_REVIEW: work over 960 minutes (16 hours), or a session from an earlier day still open.
- The design's "open from an earlier day" matches it.
- "Over 16 hours" matches it.
- "End before start" is added as a third case. It cannot be written by the app, so it should always be 0, but it is cheap to check.

**4. Needs-attention levels on the person tables**
- The levels are the designer's. No owner threshold exists.
- PR 2 uses the Tickets design's levels: 3 or more overdue; any timer over 10 hours; half or more of a person's approvals self-approved (team leads left out); no hours tracked.
- They sit in one place in the code (`tickets-analytics.build.ts`), so changing one is a one-line change.
- Red is used only for overdue ≥ 3, timers over 10 hours and reviews waiting over 2 days, as drawn.

**5. Approvals a manager can decide, and where** [21]
- Ticket review → `/tickets/[id]`.
- Ticket creation sign-off → `/tickets/[id]` (only the named approver).
- Leave → `/leave` (routed requests: only the resolved approver).
- Attendance correction → the review queue, which is HR Management → Attendance → Requests when HR is on.
- Asset request, manager step → `/my-assets`.
- Attendance corrections belong in Team approvals (Q13). Profile changes and the company-only review-queue items do not.

**6. "Hours present"** [20, stop point 6; Q8]
- HR's figure is the stored worked minutes of the attendance day. It is not first punch to last punch.
- Team reads HR's number and uses HR's reworded label. It does not count hours itself.

**7. Shift start and grace for "Late" on Team** [20]
- Team does not work out "Late" itself.
- It reads the stored daily attendance status (in, late, on leave, no-show, missing punch-out, off, checking), the same one HR Attendance shows.
- So the late rule is whatever the attendance policy says, not the design's assumed 9:30 + 60 minutes.

## Tickets (PR 2): design changes made in the build

- **Status labels follow the app:** Open · In progress · Under review, not To do · In progress · Waiting.
  - "Waiting for review" stays as the name of the review queue card and view.
  - "Cancelled" is not a status: it is a ticket closed without ever being finished.
- **Meeting tickets and tickets waiting for creation approval are left out of every count** (Q2). "Open now" equals the Kanban board's rule.
- **"Tickets finished"** shows finished and started as two counts, never a percentage. Finished is dated by the first DONE (Q3).
- **Overdue is the server's rule** (TicketTimingService), not "Open or In progress past the due date".
  - It also counts a ticket under review once its review deadline (review SLA) has passed.
  - Blocked tickets are never overdue.
- **"In today, no work logged"** is worked out as "started a workday today and no ticket timer today".
  - It does not use attendance. Attendance is read by Team (PR 4), not by Tickets.
- **Reviewer:** a round has a reviewer only once someone starts the review or decides it. Until then the reviewer shows as "Not picked up yet".
- **Hours by department** merges departments with fewer than 5 people in scope into "Other departments".
- "Design preview · sample numbers" and the sample-data footer are removed.
