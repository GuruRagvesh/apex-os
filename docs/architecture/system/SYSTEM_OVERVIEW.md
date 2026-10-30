# System Overview

```
Status:       Canonical
Date:         2026-10-30
Scope:        Verified technology stack, repository structure, deployment model and module state
Environment:  LOCAL (source inspection only; live infrastructure not inspected)
Branch:       docs/knowledge-base-recovery
Commit:       1e653eb8 (base)
Owner:        GuruRagvesh
```

Everything here is verified from source at `1e653eb8` unless marked
**(unverified)**. Live Render/Vercel configuration and the production database
have not been inspected from the current development machine.

## Stack

| Layer | Technology | Evidence |
| --- | --- | --- |
| Frontend | Next.js, React, TypeScript | `frontend/package.json` (`next dev/build`) |
| Backend | NestJS, TypeScript | `backend/package.json` (`nest start`) |
| ORM / DB | Prisma `^5.13.0` (installed version unverified), PostgreSQL | `backend/package.json`, `schema.prisma` |
| Frontend hosting | Vercel **(unverified)** | Vercel bot comments on PRs |
| Backend hosting | Render | `render.yaml` service `apex-os-backend` |
| Timezone / business date | Asia/Kolkata via `TVAService` | attendance and leave services |

## Repository structure

See [`../REPOSITORY_MAP.md`](../REPOSITORY_MAP.md) for the full map.

| Path | Role |
| --- | --- |
| `backend/src/modules/platform/` | Workday, scheduler, attendance (evaluation, punch, import, console, reports), settings, dashboard |
| `backend/src/modules/operations/` | Leave, tickets |
| `backend/src/modules/core/` | Users, transitions (exit, transfer) |
| `backend/prisma/` | `schema.prisma` (106 models), 86 migrations |
| `platforms/` | Domain slices: business, core, intelligence, operations, system, workforce |
| `apps/`, `shared/` | App shells; shared auth, configuration, UI, utilities |

## Deployment model

- `main` = production, `staging` = staging ([`GIT_WORKFLOW.md`](../../governance/GIT_WORKFLOW.md)).
- Render start command is `node dist/main.js`; **migrations are not run on deploy**.
  They are applied manually per
  [`MIGRATION_RELEASE_PROCEDURE.md`](../../operations/deployment/MIGRATION_RELEASE_PROCEDURE.md).
- Whether the Render dashboard matches `render.yaml`, which branch each service
  deploys, and whether staging uses a separate database: **(unverified)**.
- Production migration state: **(unverified)**. `main` contains 13 migrations
  promoted in PR #158 plus `20261028120000`; see the
  [attendance review](../../audits/ATTENDANCE_ARCHITECTURE_REVIEW_2026-10-30.md).

## Module state

### Employee identity and lifecycle
- Visible employee code `User.employeeId` (unique, nullable); internal key `User.id`.
- `EmploymentPeriod` (start/end, start/end reason), `ExitCase`, `DepartmentTransfer`,
  `HierarchyAssignment` (effective-dated), `UserDepartmentMembership`.
- Gaps: no employee-type history; joining/leaving dates also stored on `User`.

### Attendance
- Evidence: `AttendancePunchEvidence` (type, source, photo reference, GPS, device), `WorkSession`, `BreakLog`.
- Evaluation: `DailyAttendance` (unique per user/date; status, evaluation state, policy versions, lock, revision), `daily-attendance-evaluator.service.ts`.
- Policy: versioned `AttendancePolicy`, `ShiftPolicy`, `LeavePolicy`, `WeeklyOffPolicy`, `HolidayCalendar`/`Holiday`, `BusinessDayOverride`, per-employee `EmployeeAttendanceProfile`.
- Corrections and import: `AttendanceRegularization`, `AttendanceImportBatch`/`Row`, `AttendanceMonthClose`.

### Leave
- `LeaveRequest` with approval stages and settlement fields; `CompOffCredit`.
- Balances computed live from requests; **no ledger or balance table**.

### Tickets
- Files: `backend/src/modules/operations/tickets/{tickets.service,tickets.controller,ticket-ledger.service}.ts`, `backend/src/common/services/ticket-access.service.ts`.
- `Ticket` has separate execution/review timing (`executionDueAt`, `reviewStartedAt`, `reviewDueAt`, `reviewCycles`) and blocked fields (`isBlocked`, `blockedAt`, `blockedReason`, `blockedById`).
- Time ledger: `TicketTimeLog` plus the productive-time engine (`ded854fa`, 29 Sep).
- Unassign actions: commit `bedae4a7` (25 Jun) on `main`.
- Unverified: SLA pause while blocked, ledger coverage of every transition, self-approval and review→rework guards.

## Known risks to verify

| Risk | Status |
| --- | --- |
| HR-flagged Employee/Intern reaching HR-only leave approval | Historically documented; a fix (`b6e696c`, "Stop an employee approving their own leave") exists — full RBAC review pending |
| Staging connected to production data | Unverified |
| `NODE_ENV` vs `APP_ENV` health reporting | Unverified |
| Backup vault 404 | Unverified |
| GitHub repository publicly readable | Verified 2026-10-30 |
