# Sales CRM — settings

**Status:** Live on the Apex backend since WP-18 (`/sales-crm/settings`, `migrated: true`).
**Compartmentalised:** 2026-08-10 (Phase 2B)
**Debt identifier:** `DEBT-P2B4-SALES-CRM-SETTINGS-LEGACY-FRONTEND` (the legacy panels below remain on disk, unmounted)

## This is CRM settings, not Apex OS settings

Scope is Sales CRM configuration only. The Apex OS global settings route (`/settings`) is a different screen. People,
roles, passwords and Sales CRM access are owned by Apex OS Users & Roles; backups by the Apex backup vault.

## What the workspace shows (WP-18)

`SalesCrmSettings` is keyed by the signed-in user (an account switch remounts it) and shows only the tabs the
person's evaluated Sales CRM actions allow. No role name is checked anywhere; the server authorizes every call.

| Tab | Needs | Backend |
|---|---|---|
| CRM configuration | `crm.settings.manage` | `GET/PUT /sales-crm/settings/configuration`, versions, restore |
| Templates | `crm.settings.manage` | `/sales-crm/settings/templates` (catalog, list, create, update, status, versions, preview) |
| Database | `database.view` | the master database screen |

Owner, 17 December 2026: Profile (with Company Profile and My Password), User Management, Role Permissions and Activity
Logs left this page, because Apex OS already has them. Every CRM log entry is shown in the Apex Activity log
(`/admin/activity`, Sales and All activity), through the same scoped, redacted reader. Integrations, a read-only status
panel, was removed the same day. `company/*` and `audit/*` stay on
disk unmounted, and their endpoints are unchanged.

Behaviour that matters:

- Every change carries the version it was read at and a reason (optional for templates). A stale save shows the
  stale-edit dialog and overwrites nothing. Version history is immutable; restoring creates a new version.
- Configuration keys are labelled "Reference only: not yet enforced" (D4). Vocabularies owned by Apex workflows are
  shown read-only; service lines are edited in Database.
- Templates are plain text, company-wide, start inactive and are never deleted. Preview uses fixed sample data and is
  rendered as text. Nothing on this page sends a message (outbound delivery is WP-19).
- The activity log (now read in Apex OS) is the server's scoped, merged reader (Apex and former-CRM rows). Hidden values arrive as
  `[HIDDEN]`, secrets as `[REDACTED]`; paging is keyset ("Load more"); there is no export (D6).
- Every dialog is a `CrmDialog` with `requiredAction`, so it closes if the person loses that action mid-session; the
  Sales CRM layout re-reads access after a refused request and updates the menu.

## Files

- `frontend/components/SalesCrmSettings.tsx` — the shell and tab gating.
- `frontend/components/configuration/*`, `company/*`, `templates/*`, `audit/*`, `common/*` — the tabs and dialogs.
- `frontend/lib/settings-ui.ts`, `frontend/lib/config-fields.ts` — helpers and field schemas.
- `frontend/styles/settings.module.css` — WP-18 adds only `wp18-*` classes; nothing existing changed.

## Legacy panels (not mounted)

`ProfileSettings`, `CRMConfiguration`, `AuditLogs`, `BackupRestore`, `ImportData`, `Integrations`, `UserManagement`,
`RolePermissions`, `UserFormModal` and `lib/settings-store.ts` are the standalone CRM's browser-only screens. They are
no longer rendered. Removing them needs approval (WP-18 R23/R29).

## Route

`/sales-crm/settings` — a thin adapter in `frontend/app/(workspaces)/sales-crm/settings/page.tsx`.
