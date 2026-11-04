# KPI contract — ticket outcomes

Canonical code: `backend/src/common/constants/ticket-outcomes.ts`. Every analytics, dashboard, home and project figure uses these sets.

| Term | Statuses | Evidence in code |
|---|---|---|
| **Completed** | `DONE` | `DONE` is reachable only through review approval (`approve()`); a plain status change to DONE is refused. |
| **Cancelled** | `CLOSED` | Closing always stamps `cancelledAt` (`tickets.service.ts`, completion stamps); `TicketTimingService` reports a CLOSED ticket as `cancelled`. There is no separate CANCELLED status. |
| **Resolved / terminal** | `DONE`, `CLOSED` | "Finished either way". Use only for "no longer active" filters or a KPI explicitly labelled *resolved*. |
| **Active** | `OPEN`, `IN_PROGRESS`, `REVIEW` | Everything not terminal and not `PENDING_APPROVAL`. |

## Rules
1. "Completed", "done", "throughput", "on-time delivery" and "recognition" count **Completed** only.
2. Closing a ticket also stamps `actualCompletedAt`, so a completion timestamp alone is not proof of completion: always filter on status too.
3. **Project progress** = Completed ÷ (all linked tickets − Cancelled). Cancelled tickets are out of scope: they count as neither done nor remaining. A project with no non-cancelled tickets shows 0%.
4. A *resolved* KPI must say "resolved" on screen; it is not a completion figure.
5. **Completion time** = `ticketCompletedAt` (`ticket-outcomes.ts`), DONE tickets only:
   - First `closedAt` (set once by the system at completion).
   - Then `resolvedAt` (system, but rewritten on later terminal saves).
   - Then `actualCompletedAt` (also accepted from client input).
   - Then the latest status change to DONE in history.
   - Reopening clears the three stamps, so they always describe the latest completion.
6. **Period filters** use `completedWithinWhere(start, end)`, the same order as a database filter: start inclusive, end exclusive. A count and a per-ticket check therefore agree.
7. **Unknown stays unknown.** A DONE ticket with no stamps and no loaded history has no completion time. It is not placed in any period and is never dated from `updatedAt` or `createdAt`.

## Open business decisions (not decided here)
- **QUERY / HELP tickets closed as a workaround.** Employee-created QUERY/HELP tickets cannot currently be approved (defect TK-04), so an admin may CLOSE them to clear the queue. Those are recorded as cancelled even if the help was given. Fix TK-04, or decide whether such closures should count as completed.
- **Project progress scope.** Rule 3 follows the Phase 1 blueprint ("progress must exclude CLOSED"). Confirm that cancelled work leaves project scope.
