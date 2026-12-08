# Apex OS

Apex OS is TechnoEdge's internal operations and HR system. Employees use it to record their workday and attendance, apply for leave, and work on tickets and projects; managers, HR and admins use it to review attendance, approve requests, and manage people, departments and company assets. It is a NestJS API with a PostgreSQL database and a Next.js web app.

Every statement below was checked against the code on `staging` at commit `6a7ecc35` (19 Nov 2026). Anything that could not be checked from the code is marked **NOT CHECKED**.

---

## Module status

Status values:
- **LIVE**: reachable from the menu and backed by real API data.
- **PARTIAL**: live, but some parts are placeholders or switched off.
- **SAMPLE DATA**: the screen shows built-in demo data, not the database.
- **HIDDEN**: works, but no menu entry; reached by direct link, notification or another screen.
- **OFF**: switched off by default, or the route only redirects elsewhere.

The menu is defined in `frontend/components/layout/sidebar.tsx` (lines 62-89, role gating at 207-241). Several backend features are controlled by switches stored in the database (`AppSetting`), not by environment variables. Their code default is noted below; **whether a switch is on in staging or production is NOT CHECKED** (it lives in the database, not the code).

### Core workforce

| Module | Screen | Status | Evidence |
|---|---|---|---|
| Sign-in, password reset, change password | `/login`, `/forgot-password`, `/change-password` | LIVE | `backend/src/modules/core/auth/auth.controller.ts:13`. Reset codes are sent by email, which needs Resend configured (`backend/src/modules/platform/email/email.service.ts`) |
| Home dashboard | `/dashboard` | LIVE | Menu "Home", `sidebar.tsx:63`; `backend/src/modules/platform/dashboard/dashboard.controller.ts:10` |
| My Attendance (workday, breaks, history) | `/attendance` | LIVE | Menu "My Attendance", `sidebar.tsx:71`; page renders `MyAttendanceV2` (`frontend/app/(dashboard)/attendance/page.tsx:1`); `backend/src/modules/platform/workday/workday.controller.ts:20` |
| Attendance Console (manager review, analytics, register) | `/attendance/admin` | LIVE | Menu "Attendance Console" for managers and above, `sidebar.tsx:80`; `backend/src/modules/platform/attendance/console/attendance-console.controller.ts:49` |
| Attendance import | `/attendance/import` | HIDDEN | Only linked from inside the attendance workspace; `backend/src/modules/platform/attendance/import/attendance-import.controller.ts:43` |
| Attendance register for payroll | `/attendance/payroll` | HIDDEN, PARTIAL | No menu link. It produces an attendance register only: "Apex OS has not calculated any salary" (`backend/src/modules/platform/attendance/reports/finance-handoff.ts:367`) |
| Punch evidence and photo, phone hand-off | `/attendance/mobile-punch/[handoffId]` | OFF by default | `punchEvidenceEnabled: false` (`backend/src/modules/platform/attendance/punch/punch-evidence.types.ts:24`) |
| Attendance corrections (regularization) | inside `/attendance`, `/attendance/admin` | OFF by default | `regularizationEnabled: false` (`punch-evidence.types.ts:42`) |
| Automatic daily attendance evaluation | none | OFF by default | `shadowEnabled`, `automaticEvaluationEnabled`, `officialWriteEnabled` default false (`punch-evidence.types.ts:47-55`) |
| Attendance data recovery | none | PARTIAL | Read-only `GET health` only; "no write path yet" (`backend/src/modules/platform/attendance/recovery/recovery-flags.ts`) |
| Workday notes | `/workday-notes` | LIVE | Quick action palette (`shared/ui/frontend/components/QuickActionPalette.tsx`); `workday-notes.controller.ts:10` |
| Leave and comp-off | `/leave` | LIVE | Menu "Leave", `sidebar.tsx:72`; `backend/src/modules/operations/leave/leave.controller.ts:20`. The multi-step approval chain is OFF by default (`leaveApprovalEnabled`, `punch-evidence.types.ts:37`) |
| Calendar | `/calendar` | HIDDEN | Its only link is in a component that is not mounted (`OperationsRadar.tsx:54`) |
| My Team | `/team` | LIVE | Menu "My Team" for team leads and above, `sidebar.tsx:76`; `backend/src/modules/operations/team/team.controller.ts:10` |
| Departments and teams | `/departments`, `/departments/[id]` | LIVE | Menu "Departments", `sidebar.tsx:70` and `:84`; `backend/src/modules/core/departments/departments.controller.ts:13`; teams are managed inside departments |
| Organization hierarchy | none (API only) | LIVE | `backend/src/modules/core/hierarchy/hierarchy.controller.ts:14` |

### People and administration

| Module | Screen | Status | Evidence |
|---|---|---|---|
| Users and roles | `/users`, `/users/[id]` | LIVE | Menu "Users & Roles" for admins, `sidebar.tsx:83`; `backend/src/modules/core/users/users.controller.ts:16`, `backend/src/modules/core/roles/roles.controller.ts:12` |
| User profile | `/users/[id]/profile` | LIVE | Sidebar profile link, `sidebar.tsx:134` |
| Second profile page | `/profile` | HIDDEN | Not in the menu; the menu uses `/users/[id]/profile` |
| Transfers, exit and clearance, resignation | `/users/transfers`, `/users/clearance`, `/profile/resignation` | OFF by default | "Every switch defaults OFF" (`backend/src/modules/core/users/transitions/capabilities.service.ts:12`). Screens are reached only from notifications |
| Profile change requests | `/admin/approvals` | HIDDEN | Labelled "Open Legacy Admin Approvals" in HRMS; `backend/src/modules/core/users/change-requests.controller.ts:11` |
| Inventory (assets and asset forms) | `/assets`, `/asset-forms/[id]` | LIVE | Menu "Inventory Management" for admins and HR, `sidebar.tsx:85`; `backend/src/modules/operations/assets/` (3 controllers) |
| My asset forms | `/asset-forms` | HIDDEN | Reached only from an asset form's breadcrumb |
| Activity log | `/admin/activity` | LIVE | Menu "Activity Log", `sidebar.tsx:89`; `backend/src/modules/platform/events/events.controller.ts:183` |
| Settings | `/settings` | PARTIAL | Menu "Settings", `sidebar.tsx:88`. Direct edits of the leave, SLA and workday policies are refused (`backend/src/modules/platform/settings/settings.controller.ts:136`) |
| HRMS workspace | `/hrms` | PARTIAL | Module switcher for HR and admins, `sidebar.tsx:231`. Some sections are "planned" placeholders (`frontend/app/(workspaces)/hrms/page.tsx:287`) |
| Notifications | bell in the top bar | LIVE | `backend/src/modules/operations/notifications/notifications.controller.ts:11`. Phone push needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (`push-notification.service.ts:24`) |

### Work

| Module | Screen | Status | Evidence |
|---|---|---|---|
| Tickets | `/tickets`, `/tickets/new`, `/tickets/[id]` | LIVE | Menu "Tickets", `sidebar.tsx:64`; `backend/src/modules/operations/tickets/tickets.controller.ts:42`. Attachments need Cloudinary configured |
| Kanban board | `/kanban` | LIVE | Menu "Kanban Board", `sidebar.tsx:65` |
| Projects | `/projects`, `/projects/[id]` | LIVE | Menu "Projects", `sidebar.tsx:66`; `backend/src/modules/operations/projects/projects.controller.ts:13` |
| Analytics | `/analytics` | LIVE | Menu "Analytics" for managers and above, `sidebar.tsx:79`; `backend/src/modules/platform/analytics/analytics.controller.ts:10` |
| Review queue | inside the Attendance Console | LIVE | `backend/src/modules/platform/review-queue/review-queue.controller.ts:11` |
| Ticket suggestions (`/api/ai/*`) | panel on `/tickets/new` and `/tickets/[id]` | OFF unless a key is set | Without `OPENAI_API_KEY` every endpoint returns `disabled: true` and the screen says "coming soon" (`backend/src/modules/ai/ai.service.ts:33`, `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx:479`). Whether staging or production sets the key is NOT CHECKED |

### Sales CRM (admins only)

| Module | Screen | Status | Evidence |
|---|---|---|---|
| CRM dashboard, database, analytics, settings | `/sales-crm`, `/sales-crm/dashboard`, `/sales-crm/database`, `/sales-crm/analytics`, `/sales-crm/settings` | SAMPLE DATA | `SALES_CRM_DATA_MODE = "mock"` (`platforms/business/sales-crm/shared/frontend/api/api-connector.ts:17`) |
| CRM leads | `/sales-crm/leads` | SAMPLE DATA | Starts from `MOCK_LEADS`; the real API (`backend/src/modules/business/sales-crm/leads.controller.ts:13`) is used only when `NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED` is exactly `true` (`api-connector.ts:39`), default off |
| CRM deals, requirements sourcing | `/sales-crm/deals`, `/sales-crm/requirements-sourcing` | OFF | Placeholder "Not built yet" (`frontend/app/(workspaces)/sales-crm/deals/page.tsx:10`) |

### Public pages

| Page | Status | Evidence |
|---|---|---|
| `/` landing page, `/privacy`, `/terms` | LIVE | Static pages; `/privacy` and `/terms` are linked from the login page |
| `/welcome` | LIVE | Shown after first sign-in; static cards |

### Doubled screens: which one is in use

| Pair | In use | Evidence |
|---|---|---|
| `/attendance` and `/attendance-v2` | `/attendance` | `/attendance-v2` only redirects: `redirect('/attendance')` (`frontend/app/(dashboard)/attendance-v2/page.tsx:5`) |
| `/dashboard` and `/home-v2` | `/dashboard` (signed-in home) | They are not the same screen. `/home-v2` is an unlinked copy of the public landing page `/`: "Kept as a review/alias route" (`frontend/app/home-v2/page.tsx:3`). HIDDEN |
| `/team` and `/teams` | `/team` | `/teams` redirects to `/departments` (`platforms/workforce/teams/team-management/frontend/screens/TeamsScreen.tsx:15`) |
| `/analytics` and `/reports` | `/analytics` | `/reports` redirects (`frontend/app/(dashboard)/(platform)/reports/page.tsx:9`) |
| `/attendance/admin` and `/attendance/reviews` | `/attendance/admin` | `/attendance/reviews` redirects (`frontend/app/(dashboard)/attendance/reviews/page.tsx:11`) |
| `/settings` and `/settings/workspace` | `/settings` | redirect (`frontend/app/(dashboard)/settings/workspace/page.tsx:5`) |
| `/dashboard` and `/select-mode` | `/dashboard` | redirect (`frontend/app/(auth)/select-mode/page.tsx:6`) |

---

## Tech stack

Versions are the ones locked in `package-lock.json`.

| Part | Technology |
|---|---|
| Backend | NestJS 12.3.2, TypeScript 5.9.3, Prisma 5.22.0, Socket.IO 4.8.4, Helmet 8.1.0, Jest 30.4.2 |
| Frontend | Next.js 16.4.3 (App Router), React 19.3.1, TanStack Query 5.100.10, Zustand 4.5.7, Tailwind CSS 3.4.19, Recharts 2.15.4, dnd-kit 6.3.1, Socket.IO client 4.8.3 |
| Database | PostgreSQL. Server version: NOT CHECKED |
| Email | Resend 6.12.4 (`backend/src/modules/platform/email/email.service.ts`); SMTP settings are deprecated |
| Files | Cloudinary 2.10.0 for ticket attachments and punch photos; Google Drive for archived-user records; Cloudflare R2 for attendance-import archive copies |
| Errors | Sentry (`backend/src/instrument.ts`) |
| End-to-end tests | Playwright, in `e2e/` |
| Node.js | 26.14.0, pinned in `.nvmrc` and `backend/package.json` `engines`; CI reads `.nvmrc` |

Roles in code (`backend/src/shared/constants/roles.ts`): `SUPER_ADMIN`, `ADMIN`, `MANAGER`, `TEAM_LEAD`, `EMPLOYEE`, `INTERN`. HR is a flag on the user (`isHR`), not a role.

---

## Environments

| Environment | Branch | Backend | Frontend |
|---|---|---|---|
| Local | any | `http://localhost:3001/api` (`backend/src/main.ts:104`) | `http://localhost:3000` (Next.js default) |
| Staging | `staging` | Render service `apex-os-backend-staging`, `https://apex-os-backend-staging.onrender.com/api` (`docs/operations/deployment/STAGING_HIERARCHY_RELEASE.md`) | Vercel, `https://apex-os-frontend-staging.vercel.app` (`backend/src/shared/config/cors-origins.ts`) |
| Production | `main` (`docs/governance/GIT_WORKFLOW.md`) | Render, `https://apex-os-3nyi.onrender.com/api` (`docs/operations/stabilization/LIVE_STABILIZATION_AUDIT_MASTER.md`) | Vercel. Which of the allowed Vercel origins is the production address: NOT CHECKED |

- The Render start command does not run migrations (`render.yaml`). Migrations are a separate, human-run step: see `docs/operations/deployment/MIGRATION_RELEASE_PROCEDURE.md`.
- Database hosts for staging and production: NOT CHECKED. They are set only in the hosting dashboards.
- Whether Render redeploys automatically on merge: NOT CHECKED from the code. The staging release document says to deploy the staging backend by hand.

---

## Running locally

Every command below is a script in a `package.json` in this repository.

```bash
# from the repository root: installs the backend and frontend workspaces
npm install

# backend on port 3001 (needs DATABASE_URL and JWT_SECRET; it refuses to start without them)
npm run dev:backend

# frontend on port 3000
npm run dev:frontend
```

- Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env.local`, then fill in your own values. Never commit them.
- API health check: `http://localhost:3001/api/health`. API docs: `http://localhost:3001/api/docs` (only when `NODE_ENV` is not `production`, `backend/src/main.ts:59`).
- **Anything that touches a database** (migrations, Prisma Studio, scripts, backups, restores) follows `docs/governance/DEVELOPMENT_SAFETY_RULES.md`, `docs/governance/DESTRUCTIVE_OPERATION_POLICY.md` and `docs/operations/deployment/MIGRATION_RELEASE_PROCEDURE.md`. Read them before running any database command. Never run anything against the production database.

Checks you can run before opening a pull request (the same ones CI runs):

```bash
npm run typecheck --workspace backend
npm run typecheck --workspace frontend
npm run test:unit --workspace backend
npm run build --workspace backend
npm run build --workspace frontend
npm run architecture:check
```

---

## Where things live

| Folder | What it is |
|---|---|
| `backend/` | The NestJS API. Live code in `backend/src/modules/`, schema and migrations in `backend/prisma/`, tests in `backend/test/`. Deployed to Render |
| `frontend/` | The Next.js web app: routes in `frontend/app/`, plus components, hooks and the API client in `frontend/lib/`. Deployed to Vercel |
| `platforms/` | Frontend screens and components grouped by business area (`core`, `workforce`, `operations`, `intelligence`, `business`, `system`). The frontend builds them in through `@apex/*` path aliases in `frontend/tsconfig.json`. No backend code lives here |
| `shared/` | Frontend code shared across areas (`ui`, `auth`, `configuration`, `utilities`, `remediation`), also built in through `frontend/tsconfig.json` aliases |
| `apps/` | `apps/web/components/` holds app-wide frontend pieces (providers, command palette, session handling) used by the frontend. `apps/api` and `apps/e2e` contain only README files |
| `database/` | README files only. The live schema and migrations are in `backend/prisma/` |
| `e2e/` | Playwright end-to-end tests |
| `scripts/` | Repository checks: architecture boundaries, deployment layout, frontend contract checks |
| `docs/` | Governance, operations, security, feature and architecture documents |

The intended dependency direction between these folders is enforced by `npm run architecture:check` (`architecture-boundaries.json`).

---

## How work gets in

1. Branch from `staging`. Name it by purpose: `feat/`, `fix/`, `security/`, `chore/` or `docs/` (`docs/governance/GIT_WORKFLOW.md`).
2. Open a pull request into `staging`. One concern per pull request.
3. Checks that run on every pull request:
   - **CI** (`.github/workflows/ci.yml`): whitespace check, backend and frontend typecheck, backend unit tests, backend and frontend builds, and PostgreSQL integration tests against a throwaway database.
   - **Architecture Boundaries** (`.github/workflows/architecture-boundaries.yml`).
4. Push, merge and deploy are separate, explicit actions; approval for one does not cover the next. Production deploys come from `main`. `main` and `staging` are never force-pushed (`docs/governance/GIT_WORKFLOW.md`).

---

## Access

Accounts are issued by an administrator: the only way to create one is `POST /api/auth/register`, which requires an `ADMIN` or `SUPER_ADMIN` login (`backend/src/modules/core/auth/auth.controller.ts:24-27`). There is no self sign-up. If you need access, ask an Apex OS administrator.

---

## Licence

Internal use only. TechnoEdge © 2026. All rights reserved.
