# Sales CRM — Clients

**Status:** Live on Apex data (WP-13). Routes `/sales-crm/clients` and `/sales-crm/clients/:id`; `/sales-crm/pipeline` redirects here.

## What it owns

The client directory and the client page: profile, contacts, empanelled trainers, requirements (read-only list), activity,
follow-ups and notes, with create, edit, activity, note, follow-up and follow-up completion dialogs. The backend lives in
`backend/src/modules/business/sales-crm/clients`; the typed API client is `salesCrmClientsApi` in
`@apex/sales-crm-shared/api`; response and request types are in `@apex/sales-crm-shared`.

## Public entry (`@apex/sales-crm-clients`)

| Export | Use |
| --- | --- |
| `ClientList`, `ClientDetail` | The two screens (route adapters only) |
| `ClientRequirementEntry` | `{ clientId, pocId? }`: what the Requirements slice receives when a person starts a requirement for a client |
| `initialsOf`, `uniqueLocations`, `formatMoney`, `isStaleRecordError` | Small helpers |

## Rules the screens follow

- **No role reads.** What a person may do comes from the Sales CRM entitlement actions (`clients.view`, `clients.manage`,
  `leads.activity.create`, `followups.manage`) and from the server's `access.canEdit`. A source test enforces it.
- **Hidden values.** `paymentTerms` and `logisticsValue` arrive as `null` when the server withheld them; the page writes "Hidden".
  A trainer's rate inside the client page follows the trainer rule.
- **Stale edits.** Every edit sends `expectedUpdatedAt`. A 409 `SALES_CRM_STALE_RECORD` reloads the client, resets the form to the
  latest saved values and says why; nothing is overwritten.
- **One request per opened form.** Activities and follow-ups carry an `X-Idempotency-Key` created when the dialog opens, so a retry is one record.
- **Account switch and revocation.** Screens are keyed by person; dialogs close themselves when their action is lost; a refused request
  returns the person to Apex Home through the workspace layout.
- **Not here.** Delete, archive, owner change (Database page), client export, direct requirement creation (Requirements page, WP-12).
