# Department membership synchronization

## The invariant

| Record | Role |
|---|---|
| `User.departmentId` | **Authoritative** current department. Access, attendance, leave, approvals, tickets and the Sales CRM read it. |
| `UserDepartmentMembership` | The organisation-chart / matrix **projection**. Exactly one primary row, and it is the user's current department. Non-primary rows are legitimate secondary (matrix) memberships and are never changed by synchronization. |
| `UserRoleAssignment` | One primary, non-team assignment that carries the user's canonical role and current department. Team-scoped and non-primary rows are left alone. |

Neither projection table is an authorization source. Sales CRM membership (`sales_crm_members`) is separate and is not touched.

## Who keeps it true

`DepartmentMembershipSyncService` (`backend/src/modules/core/hierarchy/department-membership-sync.service.ts`) is the single owner.
It works on the transaction it is given and every writer of `User.departmentId` calls it in the **same transaction** as the change:

- user creation, reactivation, rehire
- the legacy department edit (`UsersService.update`, while the transfer workflow is off)
- a completed transfer (`TransferService` commit)

A preview never calls it. If the projection already matches, nothing is written and nothing is audited. A refusal or any failed write
(the audit write included) throws, which rolls the whole transaction back, the department change with it.

This lifts only the earlier "memberships are never written" Phase 4.5 boundary, and only for this invariant. Transfer business rules,
approval routing and the transfer feature switch are unchanged.

## Audit

One `OperationalEvent` per change, action `DEPARTMENT_MEMBERSHIP_SYNCED`, written in the same transaction. Its metadata holds only:
operation and reason, the user (id, name), previous and new department names, the primary-membership change, the role-assignment
change, and (when the reconciliation tool moved them) the reporting-line and legacy reporting-manager change. No credentials, hashes or
profile data.

## Reconciliation tool

`backend/scripts/department-membership-reconcile.ts`

```
npx ts-node --transpile-only scripts/department-membership-reconcile.ts                       # dry run, every user (reports only)
npx ts-node --transpile-only scripts/department-membership-reconcile.ts --user <email>         # dry run, one user
npx ts-node --transpile-only scripts/department-membership-reconcile.ts --user <email> --apply --reason "<why>" \
    [--supervisor <email>] [--reporting-manager "<name>"] [--actor-email <admin email>]
```

- Dry run is the default and writes nothing. `--apply` needs exactly one `--user` and a `--reason`: there is no bulk apply.
- Refuses any database that is not loopback. Exits non-zero on ambiguity (two stale primaries, two primary role assignments,
  an invalid supervisor or a supervisor cycle) and writes nothing.
- A re-run after applying plans no writes.
- It never calls the old D2 backfill (`scripts/backfill-d2-foundation.ts`), which is insert-only and would leave two primaries.
