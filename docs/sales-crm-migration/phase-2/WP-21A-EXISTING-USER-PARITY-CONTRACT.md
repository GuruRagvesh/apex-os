# WP-21A existing-user experience parity contract

Status: updated through Slice 5. This document records the 18 supplied screenshots against the Slice 1 baseline at
`5710ead6`, then tracks each approved parity repair. It does not approve a database write, schema change, provider call,
deployment, staging movement or source-CRM edit. Later WP-21A slices must update the gap state and tests when they
implement a repair.

## Rules

1. Familiar navigation, labels and small workflow components are preserved where doing so does not create a second
   identity, authorization, audit, configuration or integration system.
2. Apex identity, evaluated Sales CRM actions, backend scope, redaction, row locks, idempotency and server audit remain
   authoritative. A role name is never authority.
3. Newer Apex features remain: Deals, secure communications and history, settings versions, scoped audit, realtime
   refresh, notification visibility, session guards, responsive layout and accessible dialogs.
4. A visible control must work. A search field, provider switch or action that is not implemented must not pretend to
   work.
5. The standalone checkout is read-only. Only committed standalone source and the supplied screenshots are evidence.

## Screenshot-to-Apex map

| Screenshot | Familiar surface | Apex implementation | Slice-1 state |
|---:|---|---|---|
| 1 | Dashboard: Personal/Team, KPI cards, funnel, action board | Dashboard package and four scoped backend reads | Preserved |
| 2 | Leads: ownership approvals, KPIs, filters, columns, LinkedIn lead | Leads package | Preserved with placement gap G3 |
| 3 | Requirement Sourcing KPI strip and inline decision table | Requirements queue, details and secure dialogs | Completed in Slice 4 |
| 4 | Pipeline parent with Clients child and client directory | Expandable Pipeline group opens the canonical live Client directory | Completed in Slice 2 |
| 5 | Trainer directory, KPIs, list/grid, domain filtering | Trainers package | Preserved and extended |
| 6 | Analytics overview | Analytics workspace overview | Preserved |
| 7 | Manager analysis numbers | Analytics manager numbers | Preserved |
| 8 | Manager analysis graphs | Analytics manager graphs | Preserved |
| 9 | Lead lifecycle heatmap | Analytics lifecycle view | Preserved |
| 10 | Settings Profile / My Profile | Apex profile link; CRM company profile remains in CRM | Completed in Slice 5 |
| 11 | Company Profile | CRM company-profile tab | Preserved and versioned |
| 12 | My Password | Apex Settings security/password screen | Completed in Slice 5 |
| 13 | User Management list | Apex Users & Roles | Completed in Slice 5 |
| 14 | Add User | Apex user administration | Completed in Slice 5 |
| 15 | Role Permissions matrix | Evaluated Sales CRM access in Apex Users & Roles | Completed in Slice 5 |
| 16 | Activity Logs | Scoped, merged and redacted CRM audit reader | Preserved and hardened |
| 17 | Integrations | Read-only Email/WhatsApp/Teams communication status | Honest capability difference G7 |
| 18 | Communication Templates | Server templates, preview, revisions, history and status | Preserved with default-template gap G6 |

## Completed parity gaps

- **G1 — Pipeline navigation (Slice 2):** the entitlement-filtered expandable Pipeline group exposes Clients only with
  `clients.view`, and its child opens canonical `/sales-crm/clients`. The direct `/sales-crm/pipeline` compatibility route
  keeps its existing fulfilled-requirements redirect, but is not presented as the Clients page. The footer now reports
  that every workspace page is live on Apex OS.
- **G4 — Search honesty (Slice 2):** Dashboard search opens Leads; Leads, Requirements, Deals, Clients, Trainers and
  Database searches update both the URL and the real page filter. Analytics, Settings and detail pages render no shell
  search until they have a real target.
- **G3 — Leads placement (Slice 3):** Ownership Approval Pipeline appears above the figures, filters and table. The
  evaluated `leads.create` action exposes Add LinkedIn Lead and Add Lead once in the Topbar, while `leads.import`
  independently controls Import; the page no longer duplicates either create entry.
- **G2 — Requirement Sourcing (Slice 4):** four backend-scoped figures restore Unsourced Requirements, Profiles Under
  Review, Approved Profiles and Delayed Requirements. The dense inline workflow table is the default, while the newer
  card and detail views remain available. Delayed is derived from no progress for three days and never from a past
  training start date.
- **G5 — Settings familiarity (Slice 5):** the searchable navigation restores Profile, User Management, Role
  Permissions, Activity Logs, Integrations, Import Data, Advanced Configuration and Communication Templates. Profile,
  password, users and access link to their canonical Apex owners; company profile and the secured CRM settings remain
  server-backed. No legacy browser-only identity, role, password or settings store is mounted.

## Open parity gaps

- **G6 — Template continuity:** audit the six committed-source defaults and prepare deterministic, validated WP-22
  bootstrap records. Keep no-hard-delete, server rendering and immutable history.
- **G7 — Integration continuity:** retain familiar channel headings but show honest status. Outbound delivery stays off;
  fake browser connection controls and provider environment names do not return.
- **G8 — Delivery:** WP-22 apply/reconciliation/files/rollback, WP-23 contract and WP-24 staging acceptance remain
  separate gates. Feature parity does not claim that legacy data has moved or that the release is deployed.

## Slice order

1. Evidence contract (this slice).
2. Shell navigation, labels, footer and search honesty.
3. Leads placement and header entry points.
4. Scoped sourcing summary and table workflow.
5. Familiar Settings navigation over Apex-owned functions.
6. Migration-safe template and integration continuity.
7. Multi-persona browser closure and full regression.

Every slice stops at a pre-commit report. No commit, push, merge, staging move, deployment or shared database action is
implied by this contract.
