# Insights switches screen (removed)

> **Removed on 24 Nov 2026 (owner decision).** The dashboards are always on, as tabs of the Insights page, and access is by role only (`insights-dashboards.ts`, enforced on the server with 403). The switches page, its API and module, the sidebar item, the availability check and the ten switch defaults were removed. The stored `insights` settings row and the existing `INSIGHTS_SWITCH_CHANGED` audit entries were left in place; nothing was deleted from the database. The rest of this page is kept as history.

The admin screen that turns each of the ten insights dashboards on or off. Approved design: `claude/night-blue/SWITCH_DESIGN.md`, Option B, with the owner's choices of 23 Nov 2026 (DECISIONS SW1–SW5).

## Where

- **Page:** `/insights/switches` (`frontend/app/(dashboard)/insights/switches/page.tsx` → `frontend/components/insights/switches/switches-screen.tsx`).
- **Sidebar:** "Insights switches" in the Admin section, shown to Super Admin only (`INSIGHTS_SWITCHES_NAV_ITEM` in `insights-nav.ts`).
- **Backend:** `backend/src/modules/platform/insights/switches/` (`InsightsSwitchesModule`, registered in `app.module.ts`). `InsightsModule` stays read-only and does not import it.

## Routes

| Route | Guard | Body | Answer |
|---|---|---|---|
| `GET /api/insights/switches` | `JwtAuthGuard`, `RolesGuard`, `@Roles(SUPER_ADMIN)`; service checks again | none | `{ canChange, dashboards: [{ key, on, readers, lastChange: { at, byId, byName, reason } \| null }] }`, `Cache-Control: no-store` |
| `PATCH /api/insights/switches/:dashboard` | same | `{ enabled: boolean, reason: string }` (reason trimmed, 3–500) | the same body as the GET |

- `:dashboard` must be one of the ten keys exactly (`attendance`, `leave`, `workday`, `tickets`, `projects`, `people`, `assets`, `sales`, `company`, `dataHealth`); anything else, a non-boolean `enabled`, a bad reason or an extra field is 400 (main.ts pipe: whitelist, forbidNonWhitelisted).
- Everyone but a Super Admin gets 403 (ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN, with or without the HR flag); no token gets 401.

## What a change does

- One Serializable transaction: read the `insights` app setting, change one key, upsert the row (`updatedBy` = the user's id), write one `OperationalEvent`. Both are saved or neither.
- Audit entry: `actorId` = `req.user.id`, `entityType` `AppSetting`, `entityId` `insights.<key>`, `action` `INSIGHTS_SWITCH_CHANGED`, `fromState`/`toState` `'false'`/`'true'`, `beforeValue`/`afterValue` the ten-switch map, `metadata { dashboard, reason, readers }`. Visible in the Activity Log (`/admin/activity`) and in the screen's "Last changed" column.
- No change (already on/off): nothing written. Other switches and unknown keys in the stored value are kept. No row yet: created from the all-off defaults.
- Write conflict: retried up to three times after a short random pause, then 409. Changes in one server process are queued one after another.
- Takes effect on the next request: the dashboards read the switches on every request, so off answers 404 at once. Other users' sidebars follow within 5 minutes or on reload (availability cache); the admin's own browser refreshes it after a save.
- Turning off deletes nothing.

## The screen

Ten rows in number order: number and name, who can open it when on (from `DASHBOARDS[key].readers`, in plain words), On/Off, the switch, and the last change (who, when, reason) or "Never changed (default Off)". A change opens a dialog that asks for a reason; turning on names who will see data. Anyone but a Super Admin sees "Not available yet" and the page sends no request.

## Checks

- Unit: `backend/test/unit/insights-switches.spec.ts`; `insights-no-writes.spec.ts` (only `switches/` writes, and only those two writes).
- HTTP (whole AppModule, supertest, throwaway DB): `backend/test/integration/insights-switches.spec.ts` (`jest.api.config.js`).
- PostgreSQL: `backend/test/integration-pg/i11-insights-switches.int-spec.ts`.
- Rendered: `scripts/frontend/verify-insights-switches-ui.mjs` (refusal per role, Super Admin sees ten rows all Off; never clicks a switch); `verify-insights-layout.mjs ... switches` (the page at 1440, 1100, 900, 390px).

Nothing in this work turns a switch on. Turning a dashboard on in any environment is a separate decision per dashboard (D4).
