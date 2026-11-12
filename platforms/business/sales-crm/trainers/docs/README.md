# Sales CRM — Trainers

**Status:** Live on Apex data (WP-13). Routes `/sales-crm/trainers` and `/sales-crm/trainers/:id`.

## What it owns

The trainer directory and the trainer page: profile, tag blocks, empanelled clients, activity, requirements (read-only list),
feedback and document links, with create, edit, activity, feedback and document-link dialogs. The backend lives in
`backend/src/modules/business/sales-crm/trainers`; the typed API client is `salesCrmTrainersApi` in `@apex/sales-crm-shared/api`.

## Public entry (`@apex/sales-crm-trainers`)

| Export | Use |
| --- | --- |
| `TrainerList`, `TrainerDetail` | The two screens (route adapters only) |
| `availabilityLabel`, `ratingText`, `trainerName` | Small helpers |

The Requirements slice reads trainers through `salesCrmTrainersApi.options()` (no rates) and `.get()`, and the types in `@apex/sales-crm-shared`.

## Rules the screens follow

- **No role reads.** Actions: `trainers.view`, `trainers.manage`, `leads.activity.create`, `requirements.manage`, plus the server's `access.canEdit`.
- **Hidden rate.** `dailyRate` is `null` unless the person holds `sourcing.trainer_budget.view`, owns the trainer, or is an administrator; the page writes "Hidden".
- **Documents are links.** No upload. Identity and contract links are returned only to people who manage trainers, the owner and administrators. Each new link in a category is the next version.
- **Stale edits, idempotency, account switch, revocation:** as for Clients.
- **Not here.** Delete, archive, owner change (Database page), assigning a trainer to a requirement (WP-12), file upload.
