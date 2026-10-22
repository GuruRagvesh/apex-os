# Apex OS — Complete Architecture

**Evidence-based audit of what exists in the repository, not what was designed.**

Where documentation and implementation disagree, the disagreement is reported
rather than reconciled. Where something could not be established from the
repository it says **UNKNOWN / NOT PROVABLE FROM REPOSITORY**.

---

## 0. Audit provenance and repository state

| | |
|---|---|
| Audited | 2026-09-30 |
| Repository | `C:\Projects\nexus-app` |
| Branch | `feature/attendance-settings-control-center` |
| HEAD | `cf35fc6` |
| `origin/main` | `d2829d7` (PR #59, productive ticket time engine) |
| Working tree | **NOT CLEAN** — see below |

**The working tree was dirty before this audit began and was not touched.**
Fourteen files were already staged in the index — PR #57's attendance-onboarding
changes (`core/auth/*`, `core/users/*`, four new specs, a runbook, and
`UsersScreen.tsx`) — plus two untracked paths (`backend/dist-scripts/`,
`backend/scripts/run-staging-preflight.ps1`). These were staged by something
other than this audit. Nothing outside `docs/architecture/` was modified.

**Scale measured, not estimated:**

| Thing | Count |
|---|---|
| Nest modules | 46 |
| Controllers | 41 |
| Services | 69 |
| Prisma models | 58 |
| Prisma enums | 38 |
| Migrations | 50 in this checkout; 52 in the RC worktree |
| Route prefixes | 40 |
| Frontend routes (`page.tsx`) | 48 |
| Backend unit specs | 142 |
| Backend integration specs | 3 |
| Playwright e2e specs | 14 |
| Guards | 4 |
| Cron jobs | 11 |

**Audit depth is uneven, and this matters when reading the rest.** Attendance,
Leave, Comp Off, Workday, the analytics surfaces and the authorization layer
were read in detail during the work that preceded this audit. Tickets and the
ticket time engine were read at the service-surface and schema level. Sales CRM
was mapped end to end (§12.5). Comments, Task Types, Projects, Teams and the AI
module were enumerated structurally but **not read line by line** — statements
about them are correspondingly thinner, and marked where that changes the
confidence.

---

## 1. Executive system map

Apex OS is a single-tenant business operating system for **TechnoEdge**, in
daily production use by roughly 56 employees. It is not a product with tenants;
it is one company's internal platform.

It contains four business systems that share one user and department model:

1. **Ticket execution** — work assignment, review/rework cycles, SLA, and a
   productive-time ledger
2. **Workday** — session lifecycle: start day, breaks, idle, end day
3. **Attendance & HRMS** — punch evidence, daily attendance evaluation, leave,
   comp off, policy versioning, month close, payroll handoff
4. **Sales CRM** — leads only. Deals and requirements are declared placeholders.
   See §12.5.

```mermaid
flowchart TB
  subgraph Clients
    B[Browser — Next.js 14 App Router]
    M[Mobile punch handoff page]
  end
  B -->|JWT Bearer| API[NestJS 10 REST API]
  M -->|handoff token| API
  B <-->|socket.io| GW[EventsGateway]
  API --> DOM[Domain modules]
  DOM --> DB[(PostgreSQL via Prisma 5.13)]
  SCHED[11 cron jobs] --> DOM
  DOM --> R2[(Cloudflare R2 — backup vault)]
  DOM --> CLD[(Cloudinary — attachments)]
  DOM --> MAIL[Resend]
  DOM --> AI[OpenAI / Anthropic]
```

### Personas

From `src/shared/constants/roles.ts` — six roles, and no others:

`SUPER_ADMIN`, `ADMIN`, `MANAGER`, `TEAM_LEAD`, `EMPLOYEE`, `INTERN`.

**HR is not a role.** It is a boolean flag on `User` (`isHR`), checked through
`AccessPolicyService.isHrOrAdmin()`. This is architecturally significant: HR
authority is deliberately orthogonal to the organisational ladder, so an HR user
on a junior base role still has HR authority. `LeaveAccessService` contains an
explicit comment that the ladder check used to run first and broke exactly this.

Two further actor-like concepts exist that are not roles:

- **Finance recipient** — an email address in the `AppSetting` key
  `attendance.payrollReportRecipient`, never a user account
- **Attendance data operator** — anyone passing the attendance console's
  `resolveScope` eligibility, which is HR/Admin unrestricted or
  MANAGER/TEAM_LEAD narrowed to their reports

---

## 2. Technology stack

| Layer | Technology | Status |
|---|---|---|
| Frontend | Next.js 14.2.3 App Router, React 18.3 | ACTIVE |
| Frontend data | TanStack Query v5.37 | ACTIVE |
| Frontend auth state | Zustand store (`frontend/store/auth.store.ts`) | ACTIVE |
| Charts | Recharts 2.12 | ACTIVE |
| Realtime | socket.io client + `@nestjs/platform-socket.io` | ACTIVE |
| Backend | NestJS 10, TypeScript | ACTIVE |
| ORM | Prisma 5.13 / `@prisma/client` 5.13 | ACTIVE |
| Validation | `class-validator` + global `ValidationPipe` | ACTIVE — see §7.3 |
| Auth | Passport JWT, `bcryptjs` (cost 12) | ACTIVE |
| Scheduling | `@nestjs/schedule` | ACTIVE |
| Email | Resend, with SMTP fallback path | ACTIVE |
| Files | Cloudinary, base64-in-DB fallback | ACTIVE |
| Backup | Cloudflare R2 (S3 API) | ACTIVE |
| AI | OpenAI SDK; Anthropic key also read | PARTIAL — see §22 |
| Excel | workbook generation in `payroll-workbook.ts` | ACTIVE |
| Monitoring | `SENTRY_DSN` referenced | **CONFIGURED BUT UNPROVEN** — no Sentry SDK import found |
| Node version | **UNKNOWN** — no `engines` field in either package.json |

No frontend test framework is configured. Frontend behaviour is guarded by
**static-analysis scripts** (`scripts/frontend/verify-*.mjs`) and by backend
Jest specs that read frontend source as text. This is an unusual but deliberate
pattern, used repeatedly.

---

## 3. Repository structure

Two architectures coexist, and that is the single most important structural fact
about this repository.

```
backend/          NestJS app — the ONLY deployed backend. rootDir for Render.
frontend/         Next.js app — thin route adapters + legacy components
platforms/        Vertical-slice components (the target architecture)
shared/           auth, ui, utilities, configuration, time
database/         Prisma client placement target
apps/             composition shells
e2e/              Playwright
docs/             architecture, operations, decisions
scripts/          architecture validator, frontend verifiers
```

`frontend/app/**/page.tsx` files are mostly **thin route adapters** that mount a
screen from a `platforms/` slice via an `@apex/*` alias:

```tsx
import { LeaveScreen } from '@apex/workforce-leave';
export default function LeavePage() { return <LeaveScreen />; }
```

**Attendance is the exception and is deliberately frozen in the legacy layout.**
There is no `@apex/workforce-attendance` alias. Attendance screens live in
`frontend/components/attendance/` and are mounted directly. The migration was
frozen at Wave 9 to avoid restructuring the attendance engine mid-build.

`architecture-boundaries.json` + `scripts/architecture/validate-boundaries.mjs`
enforce import rules — but **only across `apps`, `platforms`, `database`,
`shared`**. It scans 234 files and explicitly reports
`legacy-active roots not yet enforced: frontend, backend, e2e`. So a
`frontend/**` file reaching deep into a `platforms/**` internal is **not
caught**. Four tracked legacy-import debts are allowlisted by id.

---

## 4. Backend module architecture

Grouped by the four platform areas that exist under `src/modules/`.

### 4.1 core/

| Module | Routes | Key services | Maturity |
|---|---|---|---|
| `core/auth` | `auth` | `AuthService` | PRODUCTION-OPERATIONAL |
| `core/users` | `users` | `UsersService` | PRODUCTION-OPERATIONAL |
| `core/departments` | `departments` | | PRODUCTION-OPERATIONAL |
| `core/roles` | `roles` | | PRODUCTION-OPERATIONAL |

### 4.2 operations/

| Module | Routes | Key services | Maturity |
|---|---|---|---|
| `operations/tickets` | `tickets`, `tickets/:id/comments` | `TicketsService`, `TicketLedgerService` | PRODUCTION-OPERATIONAL |
| `operations/leave` | `leave`, `leave/comp-off`, `leave/comp-off/requests` | `LeaveService`, `LeaveBalanceService`, `LeaveSettlementService`, `LeaveWorkingDayService`, `CompOffService`, `CompOffRequestService` | PRODUCTION-OPERATIONAL (comp-off request flow **not yet migrated** — see §13) |
| `operations/projects` | `projects` | | PRODUCTION-OPERATIONAL |
| `operations/team` | `team`, `teams` | | PRODUCTION-OPERATIONAL |
| `operations/notifications` | `notifications` | `NotificationEventService` | PRODUCTION-OPERATIONAL |
| `operations/comments` | (nested under tickets) | | SUPPORTING |

### 4.3 platform/attendance/ — thirteen sub-modules

| Sub-module | Routes | Purpose |
|---|---|---|
| `punch` | `attendance/punch-evidence`, `attendance/punch-photo`, `attendance/punch-handoff` | Immutable punch capture; photo and geo evidence; QR handoff to mobile |
| `evaluation` | `attendance/daily` | `DailyAttendanceEvaluatorService` — the official engine |
| `context` | — | `DailyContextService` — dated policy/shift/calendar/employment resolution |
| `calendar` | `attendance/calendar` | `BusinessCalendarService` — working days, holidays, weekly offs |
| `timeline` | — | `EmployeeTimelineService` — employment window per date |
| `policy` | — | `PolicyVersionService` — DRAFT→APPROVED→ACTIVE→SUPERSEDED |
| `settings` | `attendance/settings`, `attendance/settings/policy` | Policy lifecycle administration |
| `console` | `attendance/console` | HR/manager console, monthly register, scope resolution |
| `regularization` | `attendance/regularization` | Correction requests, manual recovery |
| `exceptions` | `attendance/exceptions` | Exception queue |
| `import` | `attendance/import` | Batch correction import (classify → apply) |
| `reports` | `attendance/payroll` | Month close, payroll workbook, Finance handoff |
| `summary` | `attendance/employee`, `attendance/me` | Employee dashboard read model |
| `analytics` | `attendance/analytics` | Company analytics read model |
| `processing` | — | `AttendanceProcessingService` — shadow/official mode dispatch |
| `activity` | — | Attendance activity feed |
| `vnext` (no module) | — | Pure computation: units, accrual, evaluator, shadow balance |
| `audit` (no module) | — | Pure Gate 4/5 audit tooling |

### 4.4 platform/ — everything else

`workday` + `workday/reminders`, `scheduler`, `analytics`, `dashboard`,
`settings`, `events`, `gateway`, `email`, `uploads`, `task-types`, `automation`,
`backup-vault`, `health`, `ai`, `business/sales-crm`.

### 4.5 The authority layer — `src/common/services/`

Ten services that own cross-cutting decisions. This is where authorization
actually lives, and every domain delegates to it rather than re-deriving:

| Service | Owns |
|---|---|
| `AccessPolicyService` | role naming, `isHrOrAdmin`, `canViewUser`, managed departments, payroll masking |
| `TicketAccessService` | ticket visibility, transitions, assignment, block, delete |
| `LeaveAccessService` | leave visibility and approve/reject authority |
| `SalesAccessService` | CRM scope |
| `HierarchyApprovalService` | organisational ladder |
| `AttendanceAuthorityService` | the **only** permitted writer of `WorkSession` |
| `TicketTimingService` | SLA config and timing state |
| `TVAService` | company time, business dates, financial year |
| `CompanyDateService` | company date helpers |
| `EventLoggerService` | `OperationalEvent` audit ledger |

---

## 5. Frontend architecture

48 routes in four groups: `(auth)`, `(dashboard)`, `(workspaces)`, and
unauthenticated (`/privacy`, `/terms`, `/attendance/mobile-punch/[handoffId]`).

| Surface | Route | Personas | Notes |
|---|---|---|---|
| Login / forgot / change password / select-mode / welcome | `(auth)/*` | all | `select-mode` supports SUPER_ADMIN operating in team-lead mode |
| Dashboard | `/dashboard` | all | |
| Tickets, Kanban | `/tickets`, `/tickets/[id]`, `/tickets/new`, `/kanban` | all | |
| Projects, Teams, Departments, Users | `/projects`, `/teams`, `/departments`, `/users` | manager+ | |
| My Attendance | `/attendance` | all | `AttendanceToday` + `AttendanceCalendar` |
| Attendance Console | `/attendance/admin` | HR/Admin/Manager/TeamLead | |
| Attendance Analytics | `/attendance/analytics` | HR/Admin/Manager/TeamLead | scope narrowed server-side |
| Attendance Reviews | `/attendance/reviews` | TeamLead+ | |
| Attendance Import | `/attendance/import` | HR/Admin | |
| Attendance Settings | `/attendance/settings` | HR/Admin | |
| Leave | `/leave` | all | `@apex/workforce-leave` |
| Company Analytics | `/analytics` | manager+ | ticket/SLA analytics, **not** attendance |
| Profile | `/profile`, `/users/[id]/profile` | self / authorised | composes `AttendanceLeaveSummary` at the route |
| Sales CRM | `/(workspaces)/sales-crm/*` | CRM users | 8 routes; 2 render a "Launching Soon" placeholder — §12.5 |
| Mobile punch | `/attendance/mobile-punch/[handoffId]` | employee | token-scoped, outside the dashboard shell |
| HRMS workspace | `/(workspaces)/hrms` | UNKNOWN — purpose not established |
| `/home-v2` | `/home-v2` | — | **hidden route, no nav link** — the deliberate "hidden-route-first" pattern |

### 5.1 Two analytics surfaces with the same word

`/analytics` is **ticket/SLA** analytics from `platforms/intelligence/analytics`.
`/attendance/analytics` is **attendance** analytics from
`frontend/components/attendance/`. Different domains, different backends,
similar names. Not a defect; a naming hazard.

### 5.2 Notable frontend patterns

- **Viewer-scoped cache keys.** `frontend/lib/workday-status-keys.ts` is a key
  factory that carries the viewer id into every personal query key, and reads
  wait for the viewer to resolve. This exists because personal data was being
  served from cache to the next person who logged into the same tab.
- **Route-level composition.** `platforms/**` may not import `frontend/**`, so
  attendance widgets are composed onto profile pages at the route.

---

## 6. Database architecture

58 models. Grouped by role in the system — this grouping is the useful part, not
the list.

### 6.1 Authoritative transactional records

`User`, `Role`, `Department`, `Team`, `Project`, `Ticket`, `LeaveRequest`,
`CompOffCredit`, `CompOffRequest`, `WorkSession`, `BreakLog`.

### 6.2 Immutable evidence — never rewritten

| Model | Why immutable |
|---|---|
| `AttendancePunchEvidence` | The factual record of a punch. Corrections change *interpretation*, never these rows. |
| `AttendancePunchPhoto` | Photo evidence |
| `OperationalEvent` | Append-only audit ledger |
| `ActivityLog` | Activity feed |
| `AttendanceEvent` | Attendance event stream |

### 6.3 Derived / materialised official outcomes

`DailyAttendance` is the central one: the **stored official outcome** of
evaluating one employee-day. It carries the result plus full provenance —
`attendancePolicyId`/`Version`, `shiftPolicyId`/`Version`, `holidayCalendarId`,
`weeklyOffPolicyId`, `leaveRequestId`, `punchInEvidenceId`,
`punchOutEvidenceId`, `workSessionIds[]`, `sourceFingerprint`, `revision`,
`lastRegularizationId`, `locked`/`lockedAt`.

Those provenance ids deliberately carry **no foreign keys**. The schema comment
states why: this is a historical explanation of a past decision and must survive
deletion or supersession of any policy row it names.

### 6.4 Transactional ledgers

| Model | Records |
|---|---|
| `TicketTimeLog` | Productive ticket time: `stage`, `ownerType`, `source`, `startedAt`/`endedAt`, `durationSeconds`, `countsAsWork`, `pauseReason`, and FKs to `workSessionId` / `breakLogId` |
| `ReviewCycleLog` | Review/rework cycles, including `reworkEstimatedMinutes` and `reworkWorkSeconds` (PR #59) |
| `TicketHistory` | Status transitions |

`TicketTimeLog.workSessionId` and `breakLogId` are the structural link between
ticket time and workday state — the reason a break can pause a ticket clock.

### 6.5 Versioned configuration

`AttendancePolicy`, `ShiftPolicy`, `LeavePolicy`, `HolidayCalendar`,
`WeeklyOffPolicy` all carry `policyKey` + `version` + `status` (`PolicyStatus`)
+ `effectiveFrom`/`effectiveTo` + `approvedById`/`approvedAt` +
`supersededById`, with `@@unique([policyKey, version])`.

`AppSetting` is the unversioned key/value store, holding among others
`attendance_v2` (the processing flags), `workday_policy`, and
`attendance.payrollReportRecipient`.

### 6.6 Lifecycle and import tables

`AttendanceMonthClose` (one row per `month`, `MonthCloseStatus`
OPEN→REVIEWING→FINALIZED→SENT, with a snapshot of what was true at
finalization), `AttendanceImportBatch` / `AttendanceImportRow`,
`AttendancePunchHandoff`, `WorkdayReminder`, `EmployeeProfileChangeRequest`.

### 6.7 Relationship map

```mermaid
erDiagram
  Role ||--o{ User : has
  Department ||--o{ User : employs
  User ||--o{ WorkSession : works
  WorkSession ||--o{ BreakLog : contains
  WorkSession ||--o{ TicketTimeLog : "scopes productive time"
  BreakLog ||--o{ TicketTimeLog : pauses
  User ||--o{ AttendancePunchEvidence : punches
  User ||--o{ DailyAttendance : "official day"
  User ||--o{ LeaveRequest : requests
  LeaveRequest ||--o{ CompOffCredit : consumes
  User ||--o{ CompOffCredit : holds
  CompOffRequest ||--o| CompOffCredit : grants
  User ||--o{ AttendanceRegularization : corrects
  AttendanceRegularization ||--o| DailyAttendance : revises
  EmployeeAttendanceProfile }o--|| AttendancePolicy : "assigned via shift"
  EmployeeAttendanceProfile }o--|| ShiftPolicy : assigned
  AttendancePolicy ||--o{ ShiftPolicy : parents
  User ||--o{ Ticket : assigned
  Ticket ||--o{ TicketTimeLog : accrues
  Ticket ||--o{ ReviewCycleLog : reviews
```

### 6.8 Indexing

Attendance is the most carefully indexed area. `DailyAttendance` has
`@@unique([userId, date])` plus single-column indexes on `userId`, `date`,
`status`, `evaluationState`. `AttendanceRegularization` has composite
`[userId, date]`, `[status, date]`, `[entrySource, date]` — the last two exist
specifically so range-scoped correction counts do not table-scan.

---

## 7. Authentication

### 7.1 Login

`POST /auth/login` → `AuthService.login()`:

1. Look up the user by email, including `role` and `department`
2. `bcrypt.compare` the password (hashing cost **12**)
3. Reject if inactive
4. `jwtService.sign(payload)`

### 7.2 The JWT payload is deliberately minimal

```ts
const payload = { sub: userId, email };
```

**No role, no department, no permissions in the token.** The JWT strategy's
`validate()` re-reads the user on **every request**:

```ts
const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, include: { role: true, department: true } });
if (!user || !user.isActive) throw new UnauthorizedException();
```

Two consequences worth stating plainly: a role change or a deactivation takes
effect on the very next request rather than at token expiry, and **no
authorization decision anywhere can be influenced by a forged claim**, because
there are no authorization claims to forge.

### 7.3 The ValidationPipe, and the trap it contains

`main.ts` configures it globally and correctly:

```ts
new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })
```

But the pipe decides whether to validate a handler by **reflecting its body
parameter's type**. A handler declared `@Body() body: any` reflects as `Object`,
`toValidate()` returns false, and the whitelist is silently skipped **for that
route only**. This is not theoretical — it is exactly how the Leave
mass-assignment defect existed, and the fix was to give the handler a real DTO.

**Architectural implication:** `@Body() body: any` is not a typing shortcut in
this codebase. It disables input validation. `attendance/console` and
`leave/comp-off/grant` still use untyped or inline-typed bodies.

### 7.4 Not found in the repository

`UNKNOWN / NOT PROVABLE` — refresh tokens, token rotation, server-side session
invalidation, token revocation list. Logout is client-side: the auth store
clears `apex_token` and `apexMode`, and the authenticated client clears them on
a 401 before hard-navigating to `/login?expired=true`.

---

## 8. Authorization

Four orthogonal concepts, and conflating them is the mistake the codebase
repeatedly guards against:

| Concept | Where | Example |
|---|---|---|
| **Role** | `User.role.name` | `MANAGER` |
| **Capability** | boolean on `User` | `isHR` |
| **Scope** | resolved id sets | `ConsoleScope.userIds` |
| **Workflow authority** | domain assertions | `assertCanApproveReject` |

### 8.1 The scope pattern

`AttendanceConsoleService.resolveScope()` is the reference implementation:

```ts
{ userIds: string[] | null,  // null = unrestricted (HR/Admin)
  isHr: boolean,
  eligible: boolean }        // may ask at all, independent of population size
```

`eligible` is separate from an empty `userIds` on purpose. A manager with no
reports is *permitted with nothing to show*; an employee is *not permitted*.
Both used to produce an empty list, making a refusal indistinguishable from a
quiet day. Scope is resolved as **a set of ids rather than a filter the caller
could forget to apply**.

### 8.2 Domain authority matrix

| Domain | Read | Create | Update | Approve | Finalize |
|---|---|---|---|---|---|
| Tickets | `buildTicketWhereForUser` | dept-scoped | `assertCanUpdateTicket` | `viewerCanApprove` — **never self-assigned by the owner** | — |
| Leave | `buildLeaveWhereForUser` | self only; owner from token | — | `assertCanApproveReject`: **self-approval refused**, PENDING only, role list + HR bypass | HR |
| Attendance console | `resolveScope` | — | via regularization | manager→HR chain | HR (`assertHr`) |
| Comp Off | own credits | own claim | — | manager decides, **owner cannot** | HR grants |
| Attendance analytics | `resolveScope` reused | — | — | — | — |
| Settings/policy | HR/Admin | HR/Admin | draft only | `approveDraft` | `activateDraft` |
| Users | `canViewUser` | Admin | Admin | — | — |

`canViewUser` is the single rule reused across profile, employee dashboard and
analytics: HR/Admin → true; self → true; MANAGER/TEAM_LEAD with matching
department → true; else false.

### 8.3 Frontend vs backend permission

The audited attendance and leave surfaces do **not** re-derive permission
client-side; they render what the server returns and show refusals as refusals.
`AttendanceAnalytics.tsx` inspects no role at all.

Two places where the frontend does gate on role: `components/layout/sidebar.tsx`
chooses nav entries by role, and `select-mode` offers SUPER_ADMIN a team-lead
mode. Both are **navigation convenience** — the backend re-checks — but a nav
entry visible to a role the backend refuses would produce a confusing 403 rather
than a leak.

---

## 9. Attendance architecture

The largest and most carefully built system here.

### 9.1 The three time concepts that must never merge

| Concept | Definition | Source |
|---|---|---|
| **Attendance presence** | effective Punch Out − effective Punch In | `AttendancePunchEvidence` (+ corrections) |
| **Workday time** | session span and `totalWorkMinutes` | `WorkSession` / `BreakLog` |
| **Ticket productive time** | assignee seconds on a ticket | `TicketTimeLog` |

**Break does NOT reduce attendance presence.** Confirmed in
`payroll-aggregation.ts` (`presenceMinutes` = punch out − punch in, with a
comment that worked minutes are *never* substituted), in the analytics module,
and in the employee summary module. Three independent implementations agree, and
each is mutation-tested against the break-subtraction mutant.

`AttendanceToday.tsx` carries the clearest statement of why: an earlier version
showed a 3-minute punch span against the 540-minute requirement and "read as
catastrophic failure on a day the employee had worked most of."

### 9.2 Effective-punch precedence

Now extracted to `evaluation/effective-punches.ts` and used by both the official
evaluator and the shadow driver:

```
punch in  = correction ?? first PUNCH_IN evidence ?? first session start
punch out = correction ?? last  PUNCH_OUT evidence
```

**The asymmetry is the rule, not an omission.** Punch in falls back to a
`WorkSession` start; punch out does not — a session that ended may have been
auto-closed hours later by the scheduler, and treating that as a departure would
invent presence nobody recorded.

Governing correction = the newest **dated** `HR_APPROVED` regularization. An
approved correction with no `hrDecisionAt` never governs but raises
`APPROVED_CORRECTION_WITHOUT_DECISION_TIME` rather than vanishing.

### 9.3 Evaluation states and the UNRESOLVED rule

`DailyAttendanceEvaluationState`: `CALCULATED | NEEDS_REVIEW | FINALIZED`.

**Non-applicable and blocked days produce no official record at all.** Exempt,
not-yet-employed and context-blocked days never get a `DailyAttendance` row.
This single fact drives the `notApplicable` concept in the employee dashboard
and the `noRecord` vs `needsReview` distinction in analytics.

The governing rule, stated in `attendance-console.service.ts`: *a missing
`DailyAttendance` row is reported as `NOT_EVALUATED`. It is never counted as
absence.* "We have not looked at this day yet" and "this person did not come to
work" are different facts.

### 9.4 VNext

Pure computation with **no persistence**: `vnext/attendance-units.ts`,
`leave-accrual.ts`, `vnext-evaluator.ts`, `shadow-balance.ts`. None imports
Prisma.

1 day = **6 units**. `1/3 → 2`, `1/2 → 3`, `5/6 → 5`, `1 → 6`. Integers, because
a third of a day has no binary floating-point representation.

Arrival ladder and consequence units now live on the **versioned**
`AttendancePolicy` (migration `20260929000000`, unapplied):
`officialStart`, `flexiArrivalUntil`, `lateArrivalUntil`, `halfDayArrivalUntil`
and five `...PenaltyUnits` columns. `policyFromContext()` maps them to VNext's
`ResolvedPolicy` one field at a time.

Consequences stack and cap: `rawUnits = arrivalUnits + shortfallUnits`, then
`min(raw, dailyMaximumPenaltyUnits)`. Late (3) + shortfall (2) = 5 is *emergent*,
not a stored field.

Settlement consumes **Casual Leave only**. Emergency Leave is never
automatically consumed.

### 9.5 Processing flags and fail-safe

`AppSetting` key `attendance_v2`. `automaticEvaluationEnabled`, `shadowEnabled`,
`officialWriteEnabled` — **all default `false`**.

```
automatic off                  -> DISABLED
shadow on,  official off       -> SHADOW
shadow off, official on        -> OFFICIAL
shadow on,  official on        -> CONFIGURATION_ERROR
```

The ambiguity check runs **first**, before the automatic switch, so a
contradictory configuration is reported the moment it exists rather than lying
dormant. Neither flag is given precedence — silently picking one would let the
system's behaviour and the administrator's belief differ on the single question
that decides whether attendance is real.

SHADOW calls `evaluator.evaluate()` — real rules, **no write**. OFFICIAL calls
`evaluateAndPersist`.

### 9.6 Month close and the historical-truth rule

`AttendanceMonthClose`: OPEN → REVIEWING → FINALIZED → SENT, one row per month,
nothing skips a step, and there is deliberately **no scheduler** — an automatic
dispatch would email unreviewed attendance to Finance as settled.

`lockAttendanceMonth()` takes a PostgreSQL **advisory** xact lock keyed on the
month rather than a row lock, because the close row frequently does not exist
yet and `SELECT … FOR UPDATE` on an absent row locks nothing — the classic
phantom.

**A known defect, unfixed:** `GET /attendance/daily` (range) calls
`evaluator.evaluate()` live for every date regardless of lock state, so a
finalized month's display can disagree with what was finalized if policy changed
since. The console, payroll register, employee summary and analytics all read
stored rows instead.

---

## 10. Ticket architecture

Audited at service-surface and schema level.

Lifecycle is governed by `TicketAccessService.assertCanTransitionTicket` — the
transition map lives in the backend, and the documented rule is that the
frontend must only offer transitions the backend allows.

**Productive time is a ledger, not a status timer.** `TicketTimeLog` rows carry
`stage`, `ownerType`, `source`, `countsAsWork`, `pauseReason`, and optional
`workSessionId` / `breakLogId`. `TicketLedgerService` exposes `startWorkLog`,
`endActiveLog`, `pauseActiveLogsForUser`, `resumeLogsForBreak`, `resumeWorkLog`,
`startReviewCycle`, `endReviewCycle`, `assertNoOpenLogsForClosedTicket`.

PR #59 added `resumeAfterWorkdayStart` — next-day auto-resume of the ticket a
worker's *day* (not the ticket) paused — plus `reworkEstimatedMinutes` and
`reworkWorkSeconds` on `ReviewCycleLog`, so a rework cycle carries its own
estimate separate from the original.

SLA: execution and review timers are separate (`executionDueAt` stops at REVIEW,
`reviewDueAt` starts). DONE/CLOSED must never show overdue.

---

## 11. Workday architecture

`WorkdayService` coordinates session lifecycle and is the one place three
domains meet. `AttendanceAuthorityService` is the **only** permitted writer of
`WorkSession`.

Invariants from source and its own comments: same-day re-login must not
overwrite the original `startWorkAt`; every closure path goes through one shared
finalizer; **meeting time is work time, not break time**.

`afterWorkStarted` now performs two independent best-effort actions — schedule
the workday-end reminder, and resume the ticket the previous day paused.
`closeStalePreviousDaySessions` (PR #59) sweeps previous-day open sessions.

---

## 12. Leave architecture

`LeaveRequest` carries the request, a two-stage approval chain
(`LeaveApprovalStage` MANAGER_REVIEW → HR_REVIEW → COMPLETE), compatibility
`approvedBy`/`approvedAt`, and settlement output `fundingOutcome`, `paidDays`,
`unpaidDays`.

**Attendance only sees FINAL approval.** `LeaveFactsService` requires **both**
`status = APPROVED` **and** `approvalStage = COMPLETE`, so a future path setting
APPROVED without completing the chain still cannot reach attendance.

`LeaveBalanceService.getLeaveBalance()` returns `{allocation, approved, pending,
balance}` in **days**, computed in Node by summing approved requests over the
**financial year (April–March)** — not the calendar year. Nine months of the
year the two agree, which is exactly why the wrong one survives testing.

**Create authority:** `POST /leave` accepts only intent — type, dates, reason,
half-day session. The owner comes from the token. `status` is stated as PENDING
rather than inherited from the schema default, and the service names every
column it writes rather than spreading input.

---

## 12.5 Sales CRM architecture

The one business area that **is** fully vertical-sliced, and the one whose
maturity the route count overstates.

Seven slices exist under `platforms/business/sales-crm/`: `leads`, `shared`,
`dashboard`, `analytics`, `database`, `settings`, `shell`. **None of them
contains a `backend/` directory.** The entire server side is three files in
`backend/src/modules/business/sales-crm/` — a module, `leads.controller.ts` and
`leads.service.ts` — exposing the single route prefix `sales-crm/leads`.

What each of the eight routes actually is:

| Route | Backed by | Status |
|---|---|---|
| `/sales-crm` | `SalesCrmDashboard` | frontend only |
| `/sales-crm/leads` | `sales-crm/leads` + `/bulk` | **real** |
| `/sales-crm/dashboard` | no API call in the slice | frontend only |
| `/sales-crm/analytics` | no API call in the slice | frontend only |
| `/sales-crm/database` | no API call in the slice | frontend only |
| `/sales-crm/settings` | no API call in the slice | frontend only |
| `/sales-crm/deals` | `PlannedPane` | **placeholder, badged "Launching Soon"** |
| `/sales-crm/requirements-sourcing` | `PlannedPane` | **placeholder, badged "Launching Soon"** |

The shared API layer (`shared/frontend/api/`) calls exactly two endpoints:
`/sales-crm/leads` and `/sales-crm/leads/bulk`. Seven files in the `leads` slice
import it; the `dashboard`, `analytics`, `database` and `settings` slices import
no API at all.

This is worth stating precisely because eight routes in the navigation and one
backend controller behind them is the kind of gap that a route count alone
conceals. The placeholder pattern is honest — the badge tells the user — but
`dashboard`, `analytics`, `database` and `settings` are *not* badged and render
without a data source.

---

## 13. Comp Off architecture

```mermaid
stateDiagram-v2
  [*] --> PENDING : employee claims a qualifying day
  PENDING --> APPROVED : manager decides (owner cannot)
  PENDING --> REJECTED
  APPROVED --> [*] : exactly one CompOffCredit granted
  state Credit {
    [*] --> AVAILABLE
    AVAILABLE --> USED : consumed by a COMP_OFF leave
    AVAILABLE --> EXPIRED
    AVAILABLE --> CANCELLED
  }
```

`CompOffCredit` carries `grantedOn` (the approval date), `expiresAt`,
`originalExpiresAt`, and extension provenance.

Two generations of validity coexist: legacy `defaultValidityDays` and VNext
`defaultValidityMonths` + `maximumTotalValidityMonths`. **A half-configured
policy is INVALID and never falls back to legacy days** — quoting a days figure
there would state a rule nobody set.

**Nothing sweeps credit status on a schedule.** A credit past its date keeps
`AVAILABLE` until something touches it, so counting by status alone over-reports
availability. `summarise()` in the leave slice handles this; `LeaveBalanceCard`
shows a raw count and does not.

---

## 14. Settings and policy architecture

```mermaid
stateDiagram-v2
  [*] --> DRAFT : createDraft (copies previous version forward)
  DRAFT --> APPROVED : approveDraft
  APPROVED --> ACTIVE : activateDraft
  ACTIVE --> SUPERSEDED : next version activated
```

`createNextVersion` spreads the previous row forward (`...carried`) and then
applies the patch, so a field HR did not touch keeps its value — and a **new
column survives automatically**. `status`, `version`, `approvedBy*`,
`supersededById` and the effective dates are stripped and re-set.

Editable fields are a **positive allow-list** (`POLICY_BUSINESS_FIELDS`), with a
separate `FORBIDDEN_INPUT_FIELDS` so a refusal can *name* what was refused
rather than silently dropping it.

Validation: `validateLadder` allows equality only at the first boundary (a
company with no flexi window is legitimate; an empty late band is not);
`validatePenalties` requires whole sixths in 0..6, with `dailyMaximum` at least
1 because a ceiling of zero would make every consequence free.

Historical resolution is by business date through `PolicyVersionService`.

---

## 15. Analytics architecture

| Surface | Source | Live or stored |
|---|---|---|
| `/analytics` (tickets/SLA) | `platform/analytics` | live aggregation |
| `/attendance/analytics` | stored `DailyAttendance` | **stored only — no evaluator** |
| Employee dashboard | stored rows + one live evaluate for today | mixed, deliberately |
| Monthly register | stored rows + business calendar | stored |

Company attendance analytics names four populations and never interchanges
them: every scheduled working day, those elapsed, those *this person* could have
attended, and those an arrival was recorded on. Attendance % uses the third;
On-Time % the fourth.

**Two metric-naming hazards, both real:**

1. Analytics "Late %" is computed from `lateMinutes > 0`, which includes
   `LATE_EXEMPTED`. It is an arrival-punctuality measure, not a penalty measure.
   Should be "Late Arrivals %".
2. The Monthly Register's "Late Punch Ins" column derives lateness from a
   **hardcoded `LATE_AFTER = '10:30:00'`** — the Team Leader shift start applied
   to everyone. For a regular employee on 09:30, a 10:00 arrival is late to the
   evaluator and on-time to that column.

---

## 16. Events and notifications

| Kind | Storage | Scope |
|---|---|---|
| `Notification` | persistent | user-scoped |
| `OperationalEvent` | persistent, append-only | system audit |
| `ActivityLog` | persistent | activity feed |
| `AttendanceEvent` | persistent | attendance stream |
| socket.io emissions | ephemeral | see below |

**A real defect, still present.** `EventsGateway` scopes some emissions to a
user room and broadcasts others to every connected socket:

```ts
this.server?.emit('ticket:created', { ticket });              // GLOBAL
this.server?.emit('ticket:status_changed', { ... });          // GLOBAL
this.server.to(`user:${userId}`).emit('notification:new', ...)   // scoped
this.server?.to(`user:${userId}`).emit('workday:reminder', ...)  // scoped
```

Ticket payloads therefore reach sockets whose owners may not be permitted to
view that ticket. Tracked historically as "BUG-H".

---

## 17. Files and documents

| Artifact | Metadata | Binary |
|---|---|---|
| Ticket/leave attachments | `Attachment` | Cloudinary, **base64 in PostgreSQL if Cloudinary unconfigured** |
| Punch photos | `AttendancePunchPhoto` | Cloudinary / local |
| Employee documents | `EmployeeDocument` | Cloudinary |
| Payroll workbook | not stored | generated per request |
| DB backups | R2 manifest | Cloudflare R2 |

The base64 fallback is the consequential detail: **some attachments live inside
the database and some do not**, depending on whether Cloudinary was configured
when they were uploaded. A `pg_dump` therefore captures an unpredictable subset
of binary content.

---

## 18. Backup and recovery

```mermaid
flowchart LR
  P[(Production PostgreSQL)] -->|pg_dump custom| D[dump]
  D -->|sha256 + manifest| R2[(R2 vault)]
  R2 -->|list + head + manifest| VH[backup:vault-health]
  R2 -->|download + verify + restore| RT[backup:restore-test]
  RT --> S[(apex_restore_test)]
```

`backup-identity.ts` holds two guards that fail closed in **opposite**
directions: backing up must prove the target **is** production; restoring must
prove it is **not**. An unrecognised database is refused rather than assumed
safe. `"different from the current DATABASE_URL"` is explicitly *not* the test,
because on a machine where `DATABASE_URL` is unset that comparison passes
against production.

`run-restore-test.ts` verifies the manifest checksum before restoring, reads
migration history from the **restored** database rather than the working tree,
and fails if there is none.

**Not included in a database backup:** Cloudinary binaries, R2 objects
themselves, and any attachment whose bytes live outside PostgreSQL.

---

## 19. Deployment

```mermaid
flowchart LR
  DEV[Developer] --> GH[GitHub]
  GH -->|PR to main| MAIN[main]
  MAIN --> RND[Render — rootDir: backend]
  MAIN --> VRC[Vercel — frontend]
  RND --> PG[(Render PostgreSQL)]
  RND --> R2[(R2)]
  RND --> CLD[(Cloudinary)]
  RND --> RSND[Resend]
```

`render.yaml`: `rootDir: backend`, build
`npm install --include=dev && npm run build`, start **`node dist/main.js`**.

**This corrects a widely-held assumption, including one I wrote in the cutover
runbook.** The start command previously read
`npx prisma migrate deploy && node dist/main.js`, which made every deploy,
restart and health recovery a migration event against production. It was
removed, and the file says so:

> Starting the application must NEVER mutate a database. … Migration is now an
> explicit, human-run release step.

**Migrations do not run on deploy, and this holds for both possible start
paths.** Render's dashboard start command can override `render.yaml`, and a
dashboard check on 2026-08-21 recorded that both services were in fact
configured to run `npm run start:prod` rather than `render.yaml`'s command. So
the question is what that script contains — and it is checkable:

| Start path | Command | Source |
|---|---|---|
| `render.yaml` `startCommand` | `node dist/main.js` | this checkout |
| `backend/package.json` `start:prod` | `node dist/main.js` | this checkout **and `origin/main` at `d2829d7`** |
| `backend/package.json` `start` | `node dist/main.js` | both |

All three resolve to the same command, and none of them migrates. Historically
both `render.yaml` and `start:prod` began with `npx prisma migrate deploy`; that
was removed in `44bdd0a`, and `d2829d7` confirms the clean script has reached
`main`.

The build command is `npm install --include=dev && npm run build`, and `build` is
`npx prisma generate && npx tsc -p tsconfig.json` — it generates the client, it
does not migrate.

**The residual unknown is narrow:** whether the Render dashboard's start command
has been changed to something else since 2026-08-21. Every command the repository
can name is clean — **UNKNOWN / NOT PROVABLE FROM REPOSITORY** applies only to
the live dashboard field, not to the commands themselves.

`rootDir: backend` also explains why the backend cannot import `platforms/`,
`database/` or `shared/`: they are outside the deployment root. The backend
stays legacy until the deployment root moves.

Environment variable **names** only: `DATABASE_URL`, `JWT_SECRET`,
`FRONTEND_URL`, `NODE_ENV`, `APP_ENV`, `PORT`, `COMPANY_TIMEZONE`,
`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `CLOUDINARY_*`, `OPENAI_API_KEY`,
`ANTHROPIC_API_KEY`, `SENTRY_DSN`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `RESTORE_TARGET_DATABASE_URL`,
`AUDIT_DATABASE_URL`, `EXPECTED_PRODUCTION_DB_HOST`,
`EXPECTED_PRODUCTION_DB_NAME`, `EXPECTED_STAGING_DB_HOST`,
`EXPECTED_STAGING_DB_NAME`, `ALLOW_DESTRUCTIVE_OPERATIONS`, `CONFIRM_REPAIR`.

---

## 20. Staging

**Classification: NOT OPERATIONALLY USEFUL / UNKNOWN.**

Evidence for: `backend/scripts/run-staging-preflight.ps1` exists (untracked),
`EXPECTED_STAGING_DB_HOST`/`NAME` are read by the backup identity guards, a
`staging` branch is referenced by CI, and `apex_os_staging` is a recognised
non-production marker.

Evidence against: `render.yaml` defines **one** service (`apex-os-backend`) with
no staging counterpart; there is no staging Vercel config in the repository.

Historical note carried in project memory: the `staging` branch had diverged
from `main` by 19 commits, and `APP_ENV` was once unset on a Render service,
making "am I on staging?" checks unreliable. Neither is verifiable from the
repository now.

---

## 21. Background jobs

Eleven cron jobs. **Five declare `timeZone: COMPANY_CRON_TIMEZONE` and six do
not** — the ones that do not run on the host clock, which on Render is UTC.

| Schedule | Job | Service | TZ | Mutates |
|---|---|---|---|---|
| `20 10-20 * * *` | `attendance-inday` | `AttendanceSchedulerService` | ✅ | `DailyAttendance` (mode-dependent) |
| `30 0 * * *` | `attendance-postday` | same | ✅ | `DailyAttendance` |
| `0 2 * * *` | `attendance-finalize` | same | ✅ | finalizes previous day |
| `1 0 * * *` | `setLeaveStatuses` | `SchedulerService` | ✅ | `LeaveRequest` |
| `30 18 * * 1-6` | `workdayEndReminder` | `SchedulerService` | ✅ | notifications |
| `* * * * *` | `workday-reminders` | `WorkdayReminderSchedulerService` | ❌ | `WorkdayReminder` |
| `*/15 * * * *` | `autoCloseMidnightSessions` | `SchedulerService` | ❌ | `WorkSession` |
| `0 * * * *` | `autoLogoutInactive` | `SchedulerService` | ❌ | `WorkSession` |
| `0 * * * *` | `scheduled-ticket-reminders` | `SchedulerService` | ❌ | notifications |
| `0 9 * * *` | `overdue-check` | `AutomationService` | ❌ | ticket flags |
| `0 18 * * *` | `daily-digest` | `AiCronService` | ❌ | email |

`autoCloseMidnightSessions` and `autoLogoutInactive` both mutate `WorkSession`
on the host clock. `company-time.constants.ts` documents the hazard directly.

**There is no backup cron in the repository.** `backup:database` exists as an npm
script. How production backups are actually triggered is
**UNKNOWN / NOT PROVABLE FROM REPOSITORY**.

---

## 22. External integrations

| Provider | Purpose | Code | Failure behaviour | Production dependency |
|---|---|---|---|---|
| Cloudflare R2 | backup vault | `backup-vault/r2-vault.ts` | scripts abort | backup only |
| Cloudinary | attachments, photos | `platform/uploads` | **base64 DB fallback** | soft |
| Resend | email | `platform/email/email.service.ts` | SMTP fallback, then no-op | soft |
| OpenAI | AI features | `ai/ai.service.ts` | client is `null` when key absent | soft |
| Anthropic | key read only | `ai.cron.service.ts` | digest disabled if both absent | soft — **no SDK found** |
| Render | backend + PostgreSQL | `render.yaml` | — | **hard** |
| Vercel | frontend | no config in repo | — | **hard** |
| socket.io | realtime | `platform/gateway` | degrades to polling | soft |
| Sentry | `SENTRY_DSN` read | — | — | **CONFIGURED BUT UNPROVEN** |

---

## 23. Sequence diagrams

### Login

```mermaid
sequenceDiagram
  participant U as Employee
  participant F as Next.js
  participant A as AuthController
  participant S as AuthService
  participant DB as PostgreSQL
  U->>F: email + password
  F->>A: POST /auth/login
  A->>S: login(dto)
  S->>DB: user by email (+role, +department)
  S->>S: bcrypt.compare (cost 12)
  S->>S: reject if !isActive
  S-->>F: JWT { sub, email }
  Note over F: stored as apex_token
  F->>A: every later request, Bearer token
  A->>DB: re-read user +role +department
  Note over A: role is NEVER taken from the token
```

### Punch out and presence

```mermaid
sequenceDiagram
  participant E as Employee
  participant P as PunchEvidenceController
  participant PE as PunchEvidenceService
  participant W as WorkdayService
  participant DB as PostgreSQL
  E->>P: POST /attendance/punch-evidence (photo, geo)
  P->>PE: record PUNCH_OUT
  PE->>DB: insert AttendancePunchEvidence (immutable)
  PE->>W: shared finalizer (one transaction)
  W->>DB: close session, freeze totals
  Note over DB: presence = punchOut - punchIn<br/>breaks do NOT reduce it
```

### Attendance day evaluated

```mermaid
sequenceDiagram
  participant C as attendance-postday cron
  participant PR as AttendanceProcessingService
  participant EV as DailyAttendanceEvaluatorService
  participant CX as DailyContextService
  participant LF as LeaveFactsService
  participant DB as PostgreSQL
  C->>PR: postWorkdayPass()
  PR->>PR: mode() from AppSetting attendance_v2
  alt CONFIGURATION_ERROR
    PR-->>C: refuse, report
  else SHADOW
    PR->>EV: evaluate() — READ ONLY
  else OFFICIAL
    PR->>EV: evaluateAndPersist()
    EV->>CX: dated policy, shift, calendar, employment
    EV->>LF: approved leave (APPROVED **and** COMPLETE)
    EV->>DB: punch evidence, sessions, HR_APPROVED corrections
    EV->>EV: effective punches, lateness, duration
    EV->>DB: upsert DailyAttendance + provenance
    Note over EV,DB: exempt / not-employed / blocked<br/>produce NO row at all
  end
```

### Month finalized

```mermaid
sequenceDiagram
  participant HR
  participant PC as PayrollReportController
  participant PS as PayrollReportService
  participant DB as PostgreSQL
  HR->>PC: POST finalize (month)
  PC->>PS: assertHr, assertMonth
  PS->>DB: BEGIN
  PS->>DB: pg_advisory_xact_lock(4271, yyyymm)
  Note over PS,DB: advisory, not a row lock —<br/>the close row may not exist yet
  PS->>DB: read stored DailyAttendance for month
  PS->>PS: render workbook, fingerprint the DATA
  PS->>DB: upsert AttendanceMonthClose FINALIZED
  PS->>DB: lock attendance rows
  PS->>DB: COMMIT
  Note over PS: no scheduler sends this —<br/>dispatch is always explicit
```

### Shadow comparison

```mermaid
sequenceDiagram
  participant OP as Operator
  participant D as run-shadow-comparison
  participant G as backup-identity guard
  participant CX as DailyContextService
  participant VN as VNext evaluateDay
  participant CMP as shadow-comparison
  OP->>D: --from --to, AUDIT_DATABASE_URL
  D->>G: prove target is NOT production
  Note over D,G: no fallback to DATABASE_URL
  D->>CX: dated context per employee-day
  D->>D: effective punches from IMMUTABLE evidence
  Note over D: never the stored materialized punches —<br/>that would be self-referential
  D->>VN: evaluateDay(candidate context)
  D->>CMP: compare vs stored official row
  Note over CMP: status + CL units + LWP units only.<br/>penalty units are diagnostic
  CMP-->>OP: SAME / DIFFERENT / EXCLUDED by class
```

---

## 24. Source-of-truth matrix

The most important table in this document.

| Concept | Authoritative source | Derived from it | Consumers |
|---|---|---|---|
| User identity | `User` | JWT `sub` | everything |
| Role | `User.role` **re-read per request** | — | all guards |
| HR capability | `User.isHR` | `isHrOrAdmin()` | leave, attendance, settings |
| Department | `User.departmentId`, `ManagerDeptAccess` | `managedDepartmentIds()` | scope resolution |
| Ticket state | `Ticket.status` | `TicketHistory` | board, analytics, SLA |
| Ticket productive time | `TicketTimeLog` | `getTicketTimers` | Time Left, analytics |
| Rework estimate/seconds | `ReviewCycleLog` | — | SLA, analytics |
| Workday state | `WorkSession` (+`BreakLog`) | `elapsedWorkMinutes` | workday bar, ticket pause |
| Punch evidence | `AttendancePunchEvidence` — **immutable** | effective punches | evaluator, shadow driver |
| Authoritative correction | `AttendanceRegularization` (`HR_APPROVED`, dated) | overrides punches | evaluator |
| Attendance daily outcome | `DailyAttendance` — **stored, official** | register, analytics, dashboard | payroll, HR, employee |
| Attendance presence | punch out − punch in | — | register, analytics, dashboard |
| Working day | `BusinessCalendarService` (holiday + weekly-off policies) | eligible days | register, analytics |
| Employment window | `User.joiningDate`/`lastWorkingDate` via `EmployeeTimelineService` | eligibility | evaluator, analytics |
| Attendance policy | versioned `AttendancePolicy`, resolved **by business date** | `ResolvedPolicy` | evaluator, VNext |
| Required presence | `resolveRequiredPresence(shift, policy)` — shift first, else policy, else system fallback | — | everywhere |
| Leave approval | `LeaveRequest.status` **and** `approvalStage` | `LeaveFactsService` | attendance, balance |
| Leave balance | computed in `LeaveBalanceService` over the **financial year** | — | leave screen, register |
| Comp off credit | `CompOffCredit.status` + `expiresAt` | availability counts | leave, dashboard |
| Month close | `AttendanceMonthClose.status` + per-row `locked` | period badges | analytics, payroll |
| Processing mode | `AppSetting` `attendance_v2` | `ProcessingModeState` | scheduler |
| Audit trail | `OperationalEvent` | activity feed | forensics |
| Backup integrity | R2 manifest `sha256` | restore verdict | DR |

---

## 25. API architecture

40 controller prefixes. High-risk mutations, all authenticated:

| Method | Path | Authority | Mutates |
|---|---|---|---|
| POST | `/auth/login` | public | issues JWT |
| POST | `/leave` | self; owner from token; DTO allow-list | `LeaveRequest` |
| PATCH | `/leave/:id/approve` \| `/reject` | role guard + `assertCanApproveReject` (no self) | `LeaveRequest` |
| PATCH | `/leave/:id/cancel` | owner, PENDING only | `LeaveRequest` |
| POST | `/leave/comp-off/grant` | HR/Admin in service | `CompOffCredit` |
| POST | `/leave/comp-off/requests` | self claim | `CompOffRequest` |
| POST | `/attendance/punch-evidence` | self + feature flag | evidence + session |
| POST | `/attendance/console/evaluate` | `resolveScope` eligible | `DailyAttendance` |
| POST | `/attendance/console/finalize` | HR | `DailyAttendance.locked` |
| POST | `/attendance/payroll/finalize` \| `/send` | `assertHr` | `AttendanceMonthClose` |
| POST | `/attendance/import/*` | HR/Admin | import batch → corrections |
| POST | `/attendance/regularization` | self / manager / HR by stage | corrections |
| POST/PATCH | `/attendance/settings/policy/*` | HR/Admin | versioned policy |
| GET | `/attendance/analytics/company` | `resolveScope` | none |
| GET | `/attendance/employee/:id/summary` | `canViewUser` | none |
| POST/PATCH | `/tickets/*` | `TicketAccessService` assertions | tickets, ledger |
| GET | `/health` | public | none |

---

## 26. Workflow matrix

| Workflow | Starts with | Actor/approver | Models | Final state |
|---|---|---|---|---|
| Leave request | Employee | Manager → HR | `LeaveRequest` | APPROVED / REJECTED / CANCELLED |
| Comp off claim | Employee | Manager | `CompOffRequest` → `CompOffCredit` | credit AVAILABLE |
| Comp off extension | Employee | HR | `CompOffExtensionRequest` | `expiresAt` moved forward |
| Attendance correction | Employee / manager (recovery) | Manager → HR | `AttendanceRegularization` → `DailyAttendance` | revision incremented |
| Attendance import | HR | HR reviews then applies | `AttendanceImportBatch`/`Row` | corrections applied |
| Month close | HR | HR | `AttendanceMonthClose` | SENT to Finance |
| Policy change | HR/Admin | approver then activator | versioned policy | ACTIVE, previous SUPERSEDED |
| Ticket execution | Creator | assignee, reviewer | `Ticket`, `TicketTimeLog`, `ReviewCycleLog` | DONE / CLOSED |
| Workday | Employee | self | `WorkSession`, `BreakLog` | LOGGED_OUT / AUTO_CLOSED |

---

## 27. Security architecture

Defensive posture only.

**Strengths, with evidence:**

- No authorization claim in the JWT; role and active state re-read per request
- `bcryptjs` at cost 12
- Global `ValidationPipe` with `whitelist` + `forbidNonWhitelisted`
- Positive allow-lists at write boundaries (`POLICY_BUSINESS_FIELDS`,
  `CreateLeaveRequestDto`, the explicit leave create mapping)
- Scope as resolved id sets rather than filters a caller may forget
- Self-approval refused in leave and comp off
- Immutable evidence separated from mutable interpretation
- Advisory-locked month close; per-row `locked` flags
- Backup guards failing closed in opposite directions
- Repair scripts requiring dry-run, `--apply`, a confirmation phrase, explicit
  production markers, and an explicit target list that is never discovered
- Payroll masking in `AccessPolicyService` (`maskPayrollForSelf`, `stripPayroll`)
- Secrets by env var name only; a hardcoded production credential found
  historically in `verify-manager-access.ts` was treated as P0

**Trust boundaries:**

1. Browser → API — JWT, server re-reads identity. Frontend role checks are
   navigation convenience only.
2. API → database — Prisma; write boundaries allow-listed in the audited domains
3. Operator → production — human-run migrations, dry-run repair scripts
4. Backup tooling → databases — bidirectional fail-closed guards
5. Mobile punch handoff — token-scoped route outside the dashboard shell

**Architectural risks (high level, no exploit detail):**

- `@Body() body: any` silently disables validation for a route. Two such
  handlers remain in attendance console and comp-off grant paths.
- Global socket broadcast of ticket payloads (§16)
- `frontend/**` is outside the architecture validator's enforced roots
- Leave audit-event writes are fire-and-forget (`.catch(() => {})`), so a missing
  audit event does not prove a missing action

---

## 28. Test architecture

| Kind | Count | Notes |
|---|---|---|
| Backend unit | 142 specs | the primary safety net |
| Backend integration | 3 specs | smoke-level |
| Test helpers | 7 | notably `tva-double.ts`, which reproduces `TVAService`'s real algorithms against a pinned clock rather than stubbing plausible values |
| Playwright e2e | 14 specs | UI-driven, not API-driven |
| Frontend unit | **0** | none configured |
| Architecture validator | self-tested | `architecture:test` then `architecture:check` |
| Frontend static guards | 6+ `verify-*.mjs` scripts | plus backend specs that read frontend source as text |

Mutation testing is used as a **practice rather than a framework**: scratch
scripts substitute a deliberate defect into source, run the suite, and require a
failure. This session alone killed ~100 mutants and, more importantly, caught
several guards that passed for the wrong reason — a regex built as
`` `\b${verb}\b` `` in a template literal (where `\b` is a backspace character,
so the pattern matched nothing), guards matching constraint names as substrings,
and fixtures whose values collided so a field transposition was invisible.

**Coverage is uneven by design, not by accident.** Attendance, leave, comp off,
the VNext arithmetic and the policy ladder are heavily covered. Sales CRM,
comments, task types and the AI module have little. Test count is not
correctness: three suites on `main` are currently red (`auth.otp` from a PR #57
DI change, `tva-attendance-authority` from a PR #59 mock gap, plus two
long-standing ticket/SLA failures).

---

## 29. Dependency and coupling map

```mermaid
flowchart TB
  W[WorkdayService] --> TL[TicketLedgerService]
  W --> AA[AttendanceAuthorityService]
  W --> WR[WorkdayReminderService]
  AA --> WS[(WorkSession)]
  TL --> TTL[(TicketTimeLog)]
  EV[DailyAttendanceEvaluator] --> CX[DailyContextService]
  EV --> LF[LeaveFactsService]
  EV --> PE[(AttendancePunchEvidence)]
  CX --> PV[PolicyVersionService]
  CX --> BC[BusinessCalendarService]
  CX --> ET[EmployeeTimelineService]
  CON[AttendanceConsole] --> EV
  CON --> LB[LeaveBalanceService]
  AN[AttendanceAnalytics] --> CON
  AN --> BC
  PR[PayrollReport] --> DA[(DailyAttendance)]
  SUM[EmployeeSummary] --> CX
  SUM --> EV
  VN[VNext pure] -.no DB.-> VN
```

**The three highest-coupling points:**

1. **`WorkdayService`** touches the ticket ledger, attendance authority and
   reminders. A change to session lifecycle can alter ticket timers and
   attendance presence at once. PR #59 and the reminder work both landed here and
   conflicted — the only merge conflicts in the entire Attendance integration.
2. **`DailyContextService`** is upstream of the evaluator, the employee summary
   and VNext. A change to dated resolution changes every attendance answer.
3. **`PolicyVersionService`** is shared by attendance, shift, leave, holiday and
   weekly-off policies. Its `createNextVersion` carry-forward is why new columns
   survive a draft — and why a change there would affect five domains.

---

## 30. Critical business invariants

Each supported by source, tests, or both.

1. Attendance presence = effective punch out − effective punch in. **Breaks never
   reduce it.** (three implementations, mutation-tested)
2. Workday effective work and attendance presence are separate figures, never
   substituted.
3. Ticket productive time belongs to the assignee via `TicketTimeLog`, not to a
   status duration.
4. A missing `DailyAttendance` row is `NOT_EVALUATED`, **never absence**.
5. Exempt, not-yet-employed and blocked days produce **no official record**.
6. Days before joining or after leaving are **not absences**.
7. A missing joining date is unresolved, **not employed since the epoch**.
8. Historical policy is resolved **by business date**, never by today's active
   row.
9. Approved full-day leave leaves the attendance denominator; unpaid leave does
   not.
10. Attendance consequences settle against **Casual Leave only**; Emergency Leave
    is never auto-consumed.
11. Consequence arithmetic is integer sixths; 1 day = 6 units.
12. Attendance reaches nothing until leave is **both** APPROVED **and** stage
    COMPLETE.
13. An employee cannot approve their own leave or decide their own comp off.
14. A leave request's owner comes from the token, never the body; `status` starts
    PENDING by statement, not by schema default.
15. A finalized/SENT month is read from stored rows and never re-evaluated.
16. Month close never skips a lifecycle step and is never sent by a scheduler.
17. Shadow results are never official; shadow and official modes cannot both be
    enabled.
18. A restore may never target production, and a backup may never target
    non-production.
19. Same-day re-login must not overwrite the original `startWorkAt`.
20. Meeting time is work time, not break time.
21. `AttendanceAuthorityService` is the only writer of `WorkSession`.
22. A half-configured comp-off validity policy is invalid and never falls back to
    legacy days.

---

## 31. Current maturity

| Module | Classification |
|---|---|
| Auth, Users, Departments, Roles | PRODUCTION-OPERATIONAL |
| Tickets + ledger + SLA | PRODUCTION-OPERATIONAL |
| Workday | PRODUCTION-OPERATIONAL |
| Attendance punch/evidence/evaluation/console | PRODUCTION-OPERATIONAL |
| Leave | PRODUCTION-OPERATIONAL |
| Notifications, events, email | PRODUCTION-OPERATIONAL |
| Comp Off workflow | **FUNCTIONAL BUT UNPROVEN** — migration unapplied |
| Workday Reminder V2 | **FUNCTIONAL BUT UNPROVEN** — migration unapplied |
| Employee attendance dashboard | FUNCTIONAL BUT UNPROVEN — never run against real data |
| Company attendance analytics | FUNCTIONAL BUT UNPROVEN — same |
| Attendance policy ladder | **DEVELOPMENT** — migration unapplied, no editor |
| Attendance VNext | **DEVELOPMENT** — never compared against real data |
| Attendance import / data control | PRODUCTION-PARTIAL |
| Backup vault | PRODUCTION-PARTIAL — restore never executed against a real artifact |
| Sales CRM — leads | PRODUCTION-OPERATIONAL |
| Sales CRM — dashboard, analytics, database, settings | **FRONTEND ONLY** — no API call anywhere in the slice |
| Sales CRM — deals, requirements sourcing | **PLACEHOLDER** — renders `PlannedPane`, badged "Launching Soon" |
| AI module | PRODUCTION-PARTIAL — degrades to no-op without keys |
| Staging | NOT OPERATIONALLY USEFUL / UNKNOWN |
| Sentry | CONFIGURED BUT UNPROVEN |

---

## 32. Architectural risks and debt

| # | Issue | Area | Severity | Release-blocking | Evidence |
|---|---|---|---|---|---|
| 1 | `GET /attendance/daily` live-evaluates history; a finalized month can display differently from what was finalized | Attendance | **High** | No (not used by analytics/register/dashboard) | `daily-attendance.controller.ts:82` |
| 2 | Global socket broadcast of `ticket:created` / `ticket:status_changed` | Events | **High** | No | `events.gateway.ts:69,74` |
| 3 | `@Body() body: any` disables validation per route | Security | **High** | No | console + comp-off grant handlers |
| 4 | Six cron jobs run on host clock, two mutating `WorkSession` | Operational | **High** | No | `scheduler.service.ts` |
| 5 | Three migrations unapplied anywhere | Database | **High** | **Yes** for the Attendance release | `prisma/migrations` vs production |
| 6 | Monthly Register lateness from hardcoded `10:30` | Analytics correctness | Medium | No | `attendance-console.service.ts:50,761` |
| 7 | No editor for the new policy ladder; HR cannot change a threshold without a migration | Operational | Medium | No | absence of settings UI |
| 8 | `frontend/**` outside the architecture validator's enforced roots | Architecture | Medium | No | validator output |
| 9 | Comp off expiry rule duplicated in two files, no import linking them | Correctness | Medium | No | `comp-off-presentation.ts` vs `leave-balance-api.ts` |
| 10 | Analytics "Late %" includes `LATE_EXEMPTED` | Naming | Low | No | `analytics-presentation.ts` |
| 11 | Leave audit events fire-and-forget | Observability | Medium | No | `.catch(() => {})` |
| 12 | Attachment binaries split between Cloudinary and base64-in-DB | Data | Medium | No | uploads fallback |
| 13 | No backup cron in repository | DR | **High** | No | absence |
| 14 | Render dashboard start command not re-verified since 2026-08-21 | Deployment | Medium | No — every command the repo can name is clean (§19) | `render.yaml`, `package.json` on `d2829d7` |
| 15 | Staging not operationally useful | Operational | Medium | No | one service in `render.yaml` |
| 16 | No frontend test framework | Test | Medium | No | absence |
| 17 | Three suites red on `main` | Test | Medium | No | full-suite run |
| 18 | Sentry configured but no SDK found | Observability | Medium | No | env var without import |
| 19 | Working tree dirty with another session's staged work | Process | Medium | No | §0 |
| 20 | `analytics.spec.ts` time-dependent flake | Test | Low | No | passes in isolation |
| 21 | Four Sales CRM screens render with no API call and no placeholder badge | Product surface | Low | No | §12.5 |

Counts: **High 6**, **Medium 12**, **Low 3**. Release-blocking: **1** (item 5).

---

## 33. Current release state

`origin/main` = `d2829d7`. On main: auth/users attendance onboarding (PR #57),
the leave authority P0 patch (PR #58), and the productive ticket time engine
(PR #59, including `20260928000000_review_cycle_rework_estimate`).

Locally, not pushed: `release/attendance-vnext-rc3` in a separate worktree,
carrying the Attendance release on top of `d2829d7` with three unapplied
migrations. See
`docs/operations/deployment/ATTENDANCE_VNEXT_CUTOVER_RUNBOOK.md`.

Repository state was unchanged by this audit apart from files created under
`docs/architecture/`. Start and end state identical: branch
`feature/attendance-settings-control-center`, HEAD `cf35fc6`, index carrying the
same fourteen staged files described in §0.

---

## 34. Glossary

| Term | Meaning |
|---|---|
| **Effective punch** | The punch time that officially governs: correction, else evidence, else session start (arrival only) |
| **Attendance presence** | Punch out − punch in. Breaks never subtract |
| **Effective work** | Workday's own `totalWorkMinutes`; a different figure |
| **Productive ticket time** | Assignee seconds on a ticket, from `TicketTimeLog` |
| **Unit** | One sixth of a day. 1 day = 6 units |
| **Eligible day** | An elapsed scheduled working day inside an employee's employment window |
| **Arrival ladder** | officialStart → flexiArrivalUntil → lateArrivalUntil → halfDayArrivalUntil |
| **Shadow mode** | VNext evaluates read-only; results are never official |
| **NOT_EVALUATED** | Synthetic state for a missing `DailyAttendance` row. Never absence |
| **notApplicable** | A day attendance could not apply to: exempt, before joining, after leaving |
| **Month close** | OPEN → REVIEWING → FINALIZED → SENT |
| **Policy version** | DRAFT → APPROVED → ACTIVE → SUPERSEDED, resolved by business date |
| **TVA** | Time & Value Authority — `TVAService`, the company-time source |
| **Vertical slice** | A `platforms/<platform>/<module>/<component>` unit with one public entry |
