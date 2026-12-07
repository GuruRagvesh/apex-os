# Sales CRM Deals (WP-14)

The Deals page (`/sales-crm/deals`) and the deal rules behind it. The backend lives in
`backend/src/modules/business/sales-crm/deals`; this component is the screen.

## Routes (`/api/sales-crm`)

| Method and path | Needs | Notes |
|---|---|---|
| `GET /deals` | `deals.work` | the deals of the leads in the caller's record scope; filters `search` (company), `stage`, `paymentStatus`, `status`, `leadId`; `page`, `pageSize` (at most 100) |
| `PATCH /deals/:id` | `deals.work` + the lead's owner or an admin | `expectedUpdatedAt` required; a stale one is 409 `SALES_CRM_STALE_RECORD` and nothing is written |
| `POST /leads/:id/deals` | `deals.work` + the lead's owner or an admin | stage defaults to Proposal Sent and payment to Pending; `creationRequestId` makes a retry one deal |

Out-of-scope deal or lead is 404 (existence is not revealed); in scope but not the owner or an admin is 403; a former owner with a
live grant is read-only.

## Rules the server owns

- **Money** is `null` unless the person has `deals.amount.view` or owns the deal's lead. The lead detail view redacts the same way.
  Changing the amount needs the same visibility (403 `SALES_CRM_DEAL_AMOUNT_FORBIDDEN` otherwise).
- **Won attribution**: moving a deal to Won records who won it, their department, and their team only when they are in exactly one
  active team. Re-saving a Won deal keeps the original winner. Lost clears the attribution and sets the loss time; any other stage
  clears both.
- **Value columns**: `value` (Float) and `value_next` (numeric(15,2)) are written together; reads use `value_next`. The one-time
  resync `UPDATE sales_deals SET value_next = round(value::numeric, 2) WHERE value_next IS DISTINCT FROM round(value::numeric, 2)`
  must run before this release reads `value_next`; WP-23 drops `value` and renames the column.
- **Vocabularies** equal the database CHECKs (stages, payment statuses, statuses); amounts are at most two decimals and at most
  9,999,999,999,999.99.

## Screen

Filter by company, stage, payment and status; cards on phones and a four-column facts grid on desktop; "Hidden" where the amount is
redacted; Edit deal only where the server says `access.canEdit`; account switches remount the page; a revocation of `deals.work`
closes an open edit dialog.
