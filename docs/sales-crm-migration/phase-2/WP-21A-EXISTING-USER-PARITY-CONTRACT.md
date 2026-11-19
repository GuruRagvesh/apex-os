# WP-21A existing-user experience parity contract

Status: Slice 1 evidence contract. This document records the 18 supplied screenshots and the committed Apex surface at
`5710ead6`. It does not approve a database write, schema change, provider call, deployment, staging movement or source-CRM
edit. Later WP-21A slices must update the gap state and tests when they implement a repair.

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
| 3 | Requirement Sourcing KPI strip and inline decision table | Requirements queue, details and secure dialogs | Functional adaptation with layout/formula gap G2 |
| 4 | Pipeline parent with Clients child and client directory | Client directory is live; Pipeline redirects to fulfilled requirements | Navigation gap G1 |
| 5 | Trainer directory, KPIs, list/grid, domain filtering | Trainers package | Preserved and extended |
| 6 | Analytics overview | Analytics workspace overview | Preserved |
| 7 | Manager analysis numbers | Analytics manager numbers | Preserved |
| 8 | Manager analysis graphs | Analytics manager graphs | Preserved |
| 9 | Lead lifecycle heatmap | Analytics lifecycle view | Preserved |
| 10 | Settings Profile / My Profile | Apex profile link; CRM company profile remains in CRM | Secure adaptation G5 |
| 11 | Company Profile | CRM company-profile tab | Preserved and versioned |
| 12 | My Password | Apex Settings security/password screen | Secure adaptation G5 |
| 13 | User Management list | Apex Users & Roles | Secure adaptation G5 |
| 14 | Add User | Apex user administration | Secure adaptation G5 |
| 15 | Role Permissions matrix | Evaluated Sales CRM access in Apex Users & Roles | Secure adaptation G5 |
| 16 | Activity Logs | Scoped, merged and redacted CRM audit reader | Preserved and hardened |
| 17 | Integrations | Read-only Email/WhatsApp/Teams communication status | Honest capability difference G7 |
| 18 | Communication Templates | Server templates, preview, revisions, history and status | Preserved with default-template gap G6 |

## Open parity gaps

- **G1 — Pipeline navigation:** restore an entitlement-filtered expandable Pipeline group whose Clients child opens the
  canonical `/sales-crm/clients` route. Pipeline must no longer imply that Clients means fulfilled requirements. Correct
  the inaccurate “other pages pending migration” footer at the same time.
- **G2 — Requirement Sourcing:** restore the four familiar scoped figures and default dense table with inline entry
  points. Port the committed source formulas exactly. In particular, Delayed means no progress for three days; it is not
  merely a training start date in the past. Keep the card view and detail screen as additional views.
- **G3 — Leads placement:** move Ownership Approval Pipeline above the lead figures, filters and table. Reconcile header
  actions so Import, Add LinkedIn Lead and Add Lead are familiar and not duplicated.
- **G4 — Search honesty:** the shell currently submits only Dashboard and Leads searches. Wire each visible page search
  to a real filter or do not render it.
- **G5 — Settings familiarity:** restore the familiar searchable labels while continuing to link profile/password,
  users and access to their canonical Apex owners. Never remount the legacy browser-only stores.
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
