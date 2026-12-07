# Sales CRM access-profile parity plan (old-CRM functions)

Status: PLAN ONLY. Nothing in this document has been applied. The tool that would apply it is
`backend/scripts/sales-crm-access-profile-reconcile.ts` (dry run by default, `--apply` explicit, loopback database only).
These are function-profile targets, not global-role changes. Membership, departments, roles and credentials are never touched.

## Evidence

- The old CRM's own data: rehearsal dump `crm-db-migration/salescrm-source-rehearsal.dump` (2026-11-13): 12 users, 5 roles, 9
  functions, 22 user-function rows, no per-user permission overrides, 0 teams. Only roles, departments and function codes were read.
- Provisioning defaults in the standalone source (`backend/scripts/provision-users.ts`) give the same role, department and
  function sets for the 11 original users. (That file also holds plaintext passwords: see SECURITY_BLOCKER_STANDALONE_CRM_PLAINTEXT_PASSWORDS.md.)
- Apex roles equal the old roles for all 12 people. A function grants actions; it never widens record scope.

## Approved targets (exact old-function parity)

| Person | Apex role | Target DERIVED functions |
|---|---|---|
| Ajay Singh | EMPLOYEE | PRE_SALES, SOURCING |
| Gunjan Ranglani | EMPLOYEE | PRE_SALES |
| Harshal Tilekar | EMPLOYEE | PRE_SALES (remove CLIENT_MEETING and FOLLOW_UP from the current profile) |
| Krunal Mehta | MANAGER | LEADERSHIP |
| Pavan Lalwani | ADMIN | none: canonical ADMIN is authoritative |
| Snehal Pokharkar | EMPLOYEE | PRE_SALES, SOURCING (remove CLIENT_MEETING and FOLLOW_UP) |
| Subrat Admin | SUPER_ADMIN | none: canonical SUPER_ADMIN is authoritative |
| Sumedh Sadaphal | TEAM_LEAD | CLIENT_MEETING, DEAL_CLOSING, FOLLOW_UP, LEADERSHIP, PRE_SALES, SALES |
| Sushant Gire | EMPLOYEE | DELIVERY_OPERATION, PRE_SALES, SOURCING |
| Tejas Kadam | MANAGER | LEADERSHIP |
| Vaishnavi Bhandarkawthekar | EMPLOYEE | PRE_SALES, SOURCING |
| Mitali Kamble (once onboarded) | EMPLOYEE | PRE_SALES (pending onboarding; no account exists) |

## Scope (unchanged by this operation)

Scope is not inferred from old lead counts and the tool blocks any plan that would change a person's scope.

- ADMIN / SUPER_ADMIN: COMPANY.
- MANAGER: the existing managed-department assignments only.
- TEAM_LEAD: existing TEAM/OWN behaviour until a real team mapping is approved.
- EMPLOYEE: OWN.

### Tejas Kadam (MANAGER, global department Company / Operations, CRM department Sales & Delivery)

Existing managed-department assignments (`manager_dept_access`, present before this work, not added here): Sales & Delivery, QC Team,
Retail Business, AI and R&D. His CRM scope is therefore DEPARTMENT over those four. Decision 16 (phase-1 doc 04 section 2 and
section 7 item 7; phase-2 doc 05) says Tejas stays in Company / Operations with explicit managerial CRM access and a scope set by an
admin. This operation gives him the LEADERSHIP function only and adds no department scope. Whether the three non-Sales departments
are intended CRM scope is an open question for the admin who set decision 16.

### Sumedh Sadaphal (TEAM_LEAD)

The old CRM had no team model (0 team rows in the 2026-09-11 count and in the 2026-11-13 rehearsal dump), and Apex has no team led by
him (0 led teams). His TEAM scope therefore resolves to no team, and he effectively sees his own records. After the LEADERSHIP and
SALES functions he gains analytics, audit and report views, but only over that resolved scope. This is UNRESOLVED and is not silently
converted to department scope. It needs a real team mapping to be approved first.

## Review flags (granted by the approved function table; information, not blocks)

- `leads.reassign` (PRE_SALES, SALES, LEADERSHIP): the old CRM allowed owner change to Super Admin only and used a request/approval flow
  (removed on purpose). Here the person can move leads within the existing authority check (admin, in-scope manager, or the lead owner).
- `leads.import` (PRE_SALES): bulk lead import; no per-person old-CRM evidence either way.

Nothing is granted beyond the approved function table for the exact function sets above.

## How it is applied (when approved)

1. Dry run (default): prints before/after functions, before/after effective actions, actions added and removed, owner and
   sourcing-owner eligibility, analytics/audit/deal/money visibility, scope before and after, and flags.
2. `--apply`: one transaction per person through `SalesCrmAuthorizationService.update` (notify:false), one `PROFILE_CREATED` or
   `PROFILE_UPDATED` audit row each, one documented reason. A re-run finds every profile current and writes nothing.
3. No notification, e-mail, push or realtime message is sent.
