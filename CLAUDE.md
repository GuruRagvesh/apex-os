# CLAUDE.md — working rules for Claude Code in Apex OS

Apex OS is TechnoEdge's live internal business operating system (HRMS, attendance,
leave, tickets, projects, analytics). Real employees depend on it. Attendance,
leave, identity, authorization, SLA timing and schema changes are
production-sensitive.

## Source of truth

1. Code on `github/main` and the actual database state beat any document or
   remembered conversation. Verify before claiming something is implemented,
   deployed, broken or fixed.
2. Approved business decisions live in
   [`docs/architecture/decisions/DECISION_REGISTER.md`](docs/architecture/decisions/DECISION_REGISTER.md).
   A merged PR is a code-review approval, **not** a business-policy approval.
3. Tag findings as **Verified**, **Historically documented**, **Inferred** or
   **Unresolved**.

## Hard safety rules

These restate [`docs/governance/GIT_WORKFLOW.md`](docs/governance/GIT_WORKFLOW.md),
[`DEVELOPMENT_SAFETY_RULES.md`](docs/governance/DEVELOPMENT_SAFETY_RULES.md) and
[`MIGRATION_RELEASE_PROCEDURE.md`](docs/operations/deployment/MIGRATION_RELEASE_PROCEDURE.md);
those documents win on any conflict.

- No commit, push, merge, deploy or migration without an explicit instruction for
  that specific action. Approval for one does not carry to the next.
- Never run `prisma migrate deploy|reset|dev`, `db push`, seeds, backfills or
  repair scripts against production or staging. Applying a migration is a
  human-run release step.
- Before any command that takes a `DATABASE_URL`, state which database it points
  at. Production access is read-only and must be explicitly authorized.
- Never print, commit or paste credentials, connection strings, raw production
  rows or employee personal data.
- Finalized, locked, manually corrected and payroll-closed attendance/leave
  records are never changed automatically (rulebook TP11).
- Work on a branch (`feat/`, `fix/`, `security/`, `chore/`, `docs/`); never on
  `main` or `staging`. One concern per branch.
- Do not silently fix unrelated defects — report them.

## Open blocker (as of 2026-10-30)

Migration `20261028120000_correct_attendance_window` rewrites all historical
punch-pair attendance, including locked rows, and applies a ⅓-day pay deduction
to short days. Its policy basis (`Policies_Refined.docx`) is **unverified** and
it conflicts with the 17 Oct rulebook. Treat it as **blocked for production**
until the user records an HR decision. Details:
[`docs/audits/ATTENDANCE_ARCHITECTURE_REVIEW_2026-10-30.md`](docs/audits/ATTENDANCE_ARCHITECTURE_REVIEW_2026-10-30.md).

## Repository layout

| Path | Contents |
| --- | --- |
| `backend/` | NestJS API; `backend/prisma/schema.prisma` and `migrations/` |
| `frontend/` | Next.js app |
| `platforms/` | Domain slices (business, core, intelligence, operations, system, workforce) |
| `apps/`, `shared/` | App shells and shared auth/config/ui/utilities |
| `docs/` | All documentation — see [`docs/README.md`](docs/README.md) and the documentation policy |
| `render.yaml` | Render blueprint; start command does **not** migrate |

Overview: [`docs/architecture/system/SYSTEM_OVERVIEW.md`](docs/architecture/system/SYSTEM_OVERVIEW.md).

## Danger-zone files

- `backend/src/modules/platform/workday/workday.service.ts`
- `backend/src/modules/platform/scheduler/scheduler.service.ts`
- `backend/src/modules/platform/attendance/evaluation/daily-attendance-evaluator.service.ts`
- `backend/src/modules/operations/leave/` (balance, settlement, rules)
- `backend/src/modules/operations/tickets/` and `backend/src/common/services/ticket-access.service.ts`
- `backend/prisma/schema.prisma`, `backend/prisma/migrations/`, `backend/prisma/seed*.ts`

## Commands

Run from the package folder. Dependencies are not installed by default (`npm ci`).

```bash
cd backend && npm run typecheck && npm run lint && npm test
cd frontend && npm run typecheck && npm run build
npm run architecture:check
```

`npm run db:migrate:status` (backend) is read-only, but only with an explicitly
authorized, read-only `DATABASE_URL`.

## Conventions

- Business date and timezone: Asia/Kolkata via `TVAService`; financial year April–March.
- Visible employee code is `users.employeeId` (the Apex User ID); `users.id` is the
  internal join key and must never be displayed as the employee code.
- New docs follow [`docs/governance/DOCUMENTATION_POLICY.md`](docs/governance/DOCUMENTATION_POLICY.md)
  (required header; no reports at the repository root).
