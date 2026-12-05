# Sign-in and profile responses return salary, bank and ID-number fields

**Found during:** Step 0 discovery for Analytics → HR Management (3 Dec 2026). Not fixed in the HR Management PRs, by the owner's decision.

## What happens

Two endpoints send the signed-in person's **whole `users` row** (only `password` removed) to the browser:

| Endpoint | Code | What is returned |
|---|---|---|
| `POST /api/auth/login` | `backend/src/modules/core/auth/auth.service.ts:42` loads the user with `role` and `department`; `:74` removes only `password`; `:99` returns the rest | every `User` column, plus role, department and `position` |
| `GET /api/auth/me` | `backend/src/modules/core/auth/auth.controller.ts:47-58` calls `auth.service.ts:148-157` (`getProfile`), which does the same `findUnique` with `role` and `department` and removes only `password` | every `User` column, plus role, department, `position` and `salesCrm` |

The frontend keeps the login response in `localStorage` under `apex-auth` (`frontend/store/auth.store.ts:32-70`, `partialize` keeps `user`), so these values stay in the browser after the tab is closed, until sign-out.

## Fields that should not travel with every sign-in

From `model User` in `backend/prisma/schema.prisma`:

- **Pay:** `ctcAnnual`, `basicSalary`, `salaryStructure`, `paymentMode`, `taxRegime`, `pfApplicable`, `esicApplicable`, `professionalTax`
- **Bank:** `bankName`, `accountNumber`, `ifscCode`, `accountHolderName`
- **Government IDs:** `panNumber`, `aadhaarNumber`, `uanNumber`
- **Personal:** `dateOfBirth`, `bloodGroup`, `currentAddress`, `permanentAddress`, `phone`, `emergencyName`, `emergencyPhone`, `emergencyRelation`
- **Internal:** token-revocation and lifecycle columns (for example `sessionsRevokedAt`, `accessEndsAt`), which the browser does not need

Each person only receives **their own** row; no other person's data is exposed. The risk is that the most sensitive values sit in `localStorage` on every device the person signs in from (shared or lost machines, any script injection, browser extensions), and are sent on every login and page load without being needed there.

## Suggested fix (for a separate PR; not done here)

1. Return an explicit, minimal `select` from login and `/auth/me` (id, name, email, role, department, flags the UI needs, avatar, `mustChangePassword`, `position`).
2. Serve pay, bank and ID fields only from the existing profile screens that need them, behind their current permission checks.
3. Stop persisting anything beyond the minimal user in `apex-auth`; existing stored copies are replaced at the next sign-in.
4. Add a unit test that the login and `/auth/me` responses never contain the fields above.

Tier 3 (auth), owner approval needed before any change.
