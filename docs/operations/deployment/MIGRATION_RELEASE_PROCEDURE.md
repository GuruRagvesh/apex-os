# Migration release procedure

Applying a database migration is a separate, deliberate operation. It is not a
side effect of deploying, restarting, or scaling a service.

## Why this exists

Until 2026-08-21 the backend started with:

```
npx prisma migrate deploy && node dist/main.js
```

in **two** places — `render.yaml`'s `startCommand` and `backend/package.json`'s
`start:prod`. That meant:

- merging a branch containing a migration applied it to production on the next
  deploy, with no approval step;
- an ordinary **restart** — including one Render performs by itself after a
  crash or a health-check failure — was also a schema-migration event;
- there was no point at which anyone verified *which* database was about to be
  changed.

Both now start the application and nothing else. Migration is the procedure
below.

## Staging

```bash
cd backend

# 1. Identity gate + read-only data preflight. Connects, reads, writes nothing.
APP_ENV=staging \
EXPECTED_STAGING_DB_HOST='<staging host from Render>' \
EXPECTED_STAGING_DB_NAME='<staging database from Render>' \
DATABASE_URL='<staging url>' \
npx ts-node scripts/staging-preflight.ts
```

Require `STAGING IDENTITY: PASSED` **and** `PREFLIGHT: CLEAR`. Review every
WARNING. Any BLOCKER, identity mismatch, missing `APP_ENV`, or ambiguous
database identity means stop.

The expected host and database name must be read off the Render dashboard by a
person. They are not derived from the connection string — matching the URL only
proves the connection went where the URL pointed, which says nothing about
whether that URL is staging.

```bash
# 2. What would be applied.
APP_ENV=staging DATABASE_URL='<staging url>' npm run db:migrate:status

# 3. Apply. Only after 1 and 2 are clean.
APP_ENV=staging DATABASE_URL='<staging url>' npm run db:migrate:deploy

# 4. Confirm.
APP_ENV=staging DATABASE_URL='<staging url>' npm run db:migrate:status
```

Then deploy the application, which now only starts it.

## Production

The same four steps, plus:

- **explicit approval** for that specific release;
- production identity verified independently — host *and* database name read off
  Render, not inferred from a service name or a connection string;
- a database backup taken immediately before step 3;
- a stated rollback (see `docs/operations/backup-recovery/DISASTER_RECOVERY_SOP.md`).

There is deliberately no production preflight script. The staging script's
positive `APP_ENV=staging` assertion is what makes it safe, and a production
variant would be a script whose purpose is to permit changing production — which
is exactly the thing that should require a human at every step.

## Deploy order

Additive migrations (new nullable columns, new tables, new indexes) can be
applied before the code that uses them, because existing code ignores them.
That is the normal order:

```
migrate  ->  deploy code
```

A migration that is NOT additive needs a plan of its own, and does not belong in
a routine release.

## What must never be automated

- `prisma migrate deploy` in a start command, entrypoint, Dockerfile `CMD`, or
  health check.
- `prisma migrate reset`, `prisma db push`, or any seed/repair script against a
  deployed environment.
- Any migration triggered by a merge, a tag, or a CI job without a human
  confirming the target database first.

## Sales CRM membership (allowlist) release

Sales CRM access requires an explicit ACTIVE row in `sales_crm_members` for everyone, ADMIN and SUPER_ADMIN included. No row, a
REMOVED row or an unreadable row means no CRM access (fail closed).

Migration chain: `20261121160000` (table, plus a bootstrap of active SUPER_ADMIN accounts), `20261121170000` (operational
fields), `20261121180000` (corrective: moves every ACTIVE membership that is not on the approved list to REMOVED, history kept,
audited; requires exactly one valid `guru.thanumoorthy@technoedgels.com` SUPER_ADMIN account, matched case-insensitively,
or the migration fails), `20261125120000` (transfers the approved administrator from Subrat to Guru on a database where the
previous Subrat version of `20261121180000` had already succeeded; a no-op everywhere else).

Approved administrator: since 2026-11-25 Guru Thanumoorthy (`guru.thanumoorthy@technoedgels.com`) replaces Subrat. The approved
list stays at 12 people. Guru's account must already be active, non-system and SUPER_ADMIN; no migration or script grants a role,
creates an account or renames one. The CRM tools (membership and access-profile reconciliation, onboarding, reactivation) use
Guru as their default audit actor. Subrat is no longer required anywhere.

Recovering the 2026-11-25 staging failure (`20261121180000` failed with P3018 / P0001 because no Subrat account exists): the
failed file ran as one implicit transaction, so it changed nothing (verify: no REMOVED rows and no `sales_crm_access_audits` rows
from it). After a verified backup and with the corrected code deployed, run
`npx prisma migrate resolve --rolled-back 20261121180000_sales_crm_membership_approved_only --schema prisma/schema.prisma`
and then `npx prisma migrate deploy --schema prisma/schema.prisma`. Never use `--applied` for it.

Order for an existing environment (each step is a human-run, approved release step):

1. Verified backup, then identity gate and read-only preflight as above.
2. `prisma migrate deploy` runs the whole chain. The old application never reads `sales_crm_members`, so the table is inert
   until the new code is live, and the new code starts only after the chain (including the corrective migration) has succeeded.
   There is therefore no window in which the bootstrap rows are honoured.
3. Run `scripts/sales-crm-membership-reconcile.ts` (dry run first, review the plan, then `--apply`), then
   `scripts/sales-crm-access-profile-reconcile.ts` the same way. **The migrations add only the administrator; everyone else gets
   no CRM access until these two run.** (2026-11-25: staging was left with only Guru because this step was skipped.) On a remote
   non-production database (e.g. staging, from the Render shell) set
   `SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL=approved-write:<the exact DATABASE_URL host>` for the run. The production database is
   refused by both tools whatever that variable says; production needs its own reviewed procedure.
4. `scripts/sales-crm-membership-readiness.ts` must report `ready: true`, `approvedAdministrator.activeMember: true` (Guru), and
   `approvedWithoutActiveMembership` may list only known deferrals (an inactive or not-yet-onboarded account). Remotely it needs
   `SALES_CRM_RECONCILE_REMOTE_APPROVAL=approved:<host>` (read-only).
5. Deploy the new application code.

Fresh environment (no real users yet): `migrate` -> seed/onboard users -> run the membership reconciliation -> readiness check.
`20261121180000` and `20261125120000` skip only the administrator requirement, and only while there are no non-system user accounts. Until the reconciliation
runs, Sales CRM is closed for everyone; the application logs an error at startup when there is no active administrator member,
and the readiness script exits non-zero.
