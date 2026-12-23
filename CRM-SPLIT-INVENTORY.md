# Sales CRM: Dashboard / Analytics and Reports split — inventory and decisions

Date: 2026-12-07. Integrated into the existing local checkout; local review before push.

## 1. What existed before the split

| Item | Before | After |
|---|---|---|
| `/sales-crm` and `/sales-crm/dashboard` | One combined "Sales Analytics" page with section tabs (`?section=overview, leads-followup, activity, requirements-clients, revenue, trainers`). Employees saw their own `dashboard` section | Team Lead and above: the new **Team Dashboard**. Employees: their unchanged own Dashboard, now titled "<Name>'s Today's Dashboard" |
| `/sales-crm/analytics` | A redirect only (`AnalyticsRedirect`, `?view=` → Dashboard section) | The **Analytics and Reports catalogue** (6 analytic pages + 13 reports). Old `?view=` links still go to the matching page |
| Section tabs | `?section=` on the Dashboard | Their own addresses: `/sales-crm/analytics/{overview, leads-followup, activity, requirements-clients, revenue, trainers}`. The existing reports are reused unchanged |
| Reports | none | `/sales-crm/analytics/reports/[reportSlug]` (13 slugs) |
| Sidebar / top bar | Dashboard | Dashboard; **Analytics and Reports** below Deals (`dashboard.reports.view`) |

Old links: `/sales-crm/dashboard?section=X` → `/sales-crm/analytics/<X mapped>` with the valid filters kept (`leads` and `follow-up` → `leads-followup`, `data-health` → `overview`). The target never holds `section`, so there is no loop. `/sales-crm/analytics?view=…` → the matching page.

### Permissions
- Team Dashboard: `dashboard.analytics.view` for TEAM_LEAD, MANAGER, ADMIN and SUPER_ADMIN. Sales Reports (was Analytics and Reports) and its 13 reports: separate `dashboard.reports.view`, held by everyone with Sales CRM access since 23 Dec 2026 (a DENY override removes it for one person). Each report answers in the viewer's own scope: nobody under them means only their own data, and below Admin the work of a senior, a peer or another department on those leads is left out. The analytics pages listed there still need `dashboard.analytics.view`; Download and share links need `dashboard.export` (Team Lead and above). Team Leads now have read-only `trainers.view`; edit and sensitive trainer permissions remain separately checked.
- Server: `TeamDashboardController` requires `crm.workspace.open` + `dashboard.analytics.view` (guard), and the service checks again.
- Person filter: the list is `AnalyticsService.scopePeople(user)` (the ACTIVE CRM members of the caller's *evaluated* entitlement scope, approved scope overrides included). Any other id is refused (403, one message, nothing read). In popups, the work panels (calls, stage changes, activities) refuse a person outside that list. The lead panels may name a former owner or creator, but their rows are still read inside the caller's lead scope.
- Lead scope: `SalesAccessService.buildLeadWhereForUser({}, user, { includeGrants: false })` is applied in the database before every count, group and page.
- Masking: only safe fields leave the server (lead id for the authorised link, company label, stages, person names, dates and counts). There is no contact field, amount or note text. Lead links are shown only when the viewer may open Leads.

## 2. Data facts (from the code and schema)

| Fact | Value | Source |
|---|---|---|
| Stages (17, in order) | Created, Cold, Level 0, Level 0(A), Level 1, Level 1(A), Level 2, Level 3, Level 3(A), Level 4, Level 4(A), Level 4(B), Level 5, Level 6, Closed, Invalid, Hold | `ANALYTICS_STAGES` (analytics.constants.ts) |
| Inactive stages | Closed, Invalid, Hold | `LEAD_INACTIVE_STAGES` (used by the existing Leads `kpi=active`) |
| Sources | No fixed list. `Lead.leadSource` is free text holding one or several comma-separated names. The filter options are read from the caller's scoped leads, split on commas and de-duplicated without regard to case or spacing. Filtering uses `contains`, case-insensitive (the existing Analytics rule) | `sourcesOf`, `TeamDashboardService.options` |
| Time zone | Asia/Kolkata (`SALES_CRM_TIMEZONE`, `analyticsTimezone(user)`) | analytics-time.ts |
| Financial year | Starts in the month given by `TVAService.financialYearStartMonth()` (config `FINANCIAL_YEAR_START_MONTH`, default 4 = April) | tva.service.ts |
| Quarters | Three-month blocks counted from the FY start month. With April they equal calendar quarters, so the quarter question has no open choice at the current config | crm-date-presets.ts |
| Lead owner | `Lead.ownerId` | schema |
| Lead creator | `Lead.createdById`. When that is empty, the earliest creation activity (`LEAD_CREATED_ACTIVITY_TYPES`) is used, otherwise "Not recorded" | `newLeadRows` |
| Stage change | `LeadActivity` of type `Status Changed` or `Stage Change`, `previousStage` → `newStage`. Actor = `createdById`, time = `occurredAt`. Only genuine transitions count (both present and different after trimming); repeats on one lead count separately | `isGenuineTransition` |
| Activity | `LeadActivity` not in `ANALYTICS_SYSTEM_ACTIVITY_TYPES` (the existing "engagement" rule). Actor = `createdById`, time = `occurredAt` | `isManualActivity` |
| Follow-up assignee | `FollowUp.createdById` (the CRM's canonical follow-up assignee; there is no separate assignee user column) | schema / followups module |
| Call | `followupCategory(type) === 'calls'`, not cancelled = planned. Done = status Completed | `isPlannedCall`, `isDoneCall` |
| Overdue follow-up | Not Completed / Cancelled, no completion time, `dueAt` before now minus the existing 5-minute grace | `overdueFollowupLeadCondition` |

## 3. Shared Date filter (Dashboard panels and every dated report)

Every preset resolves to whole local days in the org time zone: inclusive `from`–`to` days, shown on the page, with instants `[from 00:00, day-after-to 00:00)` (the upper bound is exclusive). It defaults to **Today** (owner): the whole day, so calls later today appear as pending.

| Preset | Range |
|---|---|
| Today / Yesterday | that day |
| Last 10 days | today and the 9 days before |
| This quarter / This financial year | start of the period to today |
| Last quarter / Last financial year | the whole previous period |
| A particular date | that day |
| Custom range | From–To inclusive (From ≤ To, at most 1830 days) |
| Last week | the previous calendar week, Monday to Sunday (Monday 00:00 to this Monday 00:00), owner-confirmed |
| Last one month | the whole previous calendar month (1st of last month to the 1st of this month), owner-confirmed |
| Last three months | the previous three full calendar months (e.g. in January: October to December), owner-confirmed |

## 4. Team Dashboard definitions

Order, top to bottom: KPI cards → filter bar → Row 1 (Leads by Person, Lead Funnel, Calls by Person) → Row 2 (Newly Added Leads, Stage Changes by Person, Activities by Person).

| Card | Count | Drill-through (Leads page) | Filters |
|---|---|---|---|
| Total Leads | every current lead in scope | `?inScope=1` | none |
| Active Leads | in scope, stage not Closed / Invalid / Hold | `?inScope=1&kpi=active` | none |
| New Leads | in scope, created in the Date range | `?inScope=1&createdFrom=…&createdTo=…` (resolved days) | **Date only** (owner) |
| Overdue Follow-ups | distinct leads in scope with an overdue incomplete follow-up | `?inScope=1&overdueFollowups=1` | none |

The Leads page is a shared directory (every lead for `leads.view`). `inScope=1` adds the same operational scope the card counted in, so the list reproduces the number. The new keys are validated, shown as chips and each one can be cleared.

| Panel | Basis | Person means |
|---|---|---|
| Leads by Person | leads created in the period, excluding current Invalid / Closed; zeros and former creators retained | creator |
| Lead Funnel | leads created in the period, by current stage. All 17 stages plus any unknown stage; counts only, no conversion implied | owner |
| Calls by Person | Done uses completion date; Planned uses scheduled date; popup is the deduplicated union | follow-up creator (assignee) |
| Newly Added Leads | unique leads created in the period: POC, company, created time, creator | creator |
| Stage Changes by Person | genuine transitions in the period; popup: lead, previous, new, current stage, time | actor |
| Activities by Person | manual activities in the period, "N activities across M leads"; popup: every counted activity, lead, type, date/time | actor |

Each count and its popup use one shared reader (`callRows`, `transitionRows`, `activityRows`, `newLeadRows`), so they cannot disagree.

## 5. Reports (`/sales-crm/analytics/reports/<slug>`)

| Slug | Status | Definition used |
|---|---|---|
| activity | built | manual activities by person, type and lead, in the period |
| stage-changes | built | genuine transitions by actor and by from → to |
| new-leads | built | leads created in the period, by creator (activity fallback) |
| lead-stages | built (snapshot) | current leads per stage, all stages, with % share |
| pipeline | partial (snapshot) | lead counts per existing funnel group (`FUNNEL_GROUPS`). Other measures pending |
| follow-ups | built | date basis Scheduled (dueAt), Completed (completedAt) or Overdue; states planned, pending, completed, overdue |
| sources | built | leads created in the period by recorded source (a multi-source lead counts under each) |
| leads-no-task | built (snapshot) | leads with no follow-up and no activity other than the creation entry, EVER, any stage. Not an inactivity report |
| leads-no-contact | PENDING | — |
| last-connect | PENDING | — |
| leads-no-information | PENDING | — |
| first-contact | PENDING | — |
| duplicates | PENDING | — |

A pending report returns its definition and open questions, with no figures. Snapshot reports hide the Date filter.

## 6. Unresolved — needs the owner

Each one is isolated behind a named constant, so confirming it is a one-place change.
1. ~~Last week / Last one month / Last three months~~: RESOLVED 2026-12-07, calendar periods (see §3). `PENDING_DATE_PRESETS` is now empty.
2. **Total / Active as current inventory** (ignoring the Date filter), and **Active = not Closed / Invalid / Hold**: recommended, not confirmed (`INVENTORY_DEFINITION_CONFIRMED`, `ACTIVE_LEADS_DEFINITION_CONFIRMED`). The internal confirmation flags remain; explanatory card text is hidden as requested.
3. **Overdue = incomplete and due before now** (with the 5-minute grace): recommended, not confirmed (`OVERDUE_DEFINITION_CONFIRMED`).
4. **New Leads card**: should Person, Stage or Source also apply? Today, Date only.
5. **leads-no-contact**: missing contact details, or no contact attempt recorded?
6. **last-connect**: which activity types count as a "connect"? Are the day buckets fixed?
7. **leads-no-information**: which fields are required?
8. **first-contact**: what counts as the first contact? Business days or calendar days?
9. **duplicates**: which fields match (phone, email, company), and how fuzzy?
10. **pipeline**: which further measures (value, ageing, conversion) are wanted?

## 7. Migration and index recommendations (written only; nothing applied)

No migration is needed: every field used already exists. Existing indexes already cover the main paths:
`Lead(ownerId, createdAt)`, `Lead(createdById, createdAt)`, `Lead(createdAt)`, `Lead(leadStage)`, `LeadActivity(createdById, occurredAt)`, `LeadActivity(occurredAt)`, `FollowUp(status, dueAt)`, `FollowUp(createdById, dueAt)`, `FollowUp(leadId, dueAt)`.

Recommended only if production volumes show slow plans (check with `EXPLAIN ANALYZE` on staging first):
- `LeadActivity(activityType, occurredAt)`: stage-change reads filter by type plus time.
- `FollowUp(completedAt)`, or `(status, completedAt)`: the follow-up report's Completed basis.
- `leadSource` filtering uses `contains` and cannot use the B-tree index. If source filtering becomes slow, a `pg_trgm` GIN index on `Lead.leadSource` would help, or (better long term) a normalised lead-source join table.

## Confirmed counting and live updates (2026-12-07)

- Leads by Person credits `Lead.createdById`, excludes current Invalid and Closed, and uses creation date. Transfers do not change creator credit. The count and drilldown share one predicate.
- Calls Done uses `completedAt`; Planned uses `dueAt`. Call, First Call, Callback, Retry and Follow-up Call qualify; cancelled calls do not. The popup returns the union once per follow-up.
- Newly Added Leads reads unique Lead rows by creation time: POC, Company, Created date/time, Created by. Edits and activities do not create another lead.
- Activities drilldown lists each counted manual activity event, including several on one lead; it no longer collapses to latest-per-lead rows. Stage changes retain the genuine-transition rule.
- Existing saved lifecycle events invalidate the visible dashboard and popups, coalesced for 250ms. No interval polling. Scoped dashboard observers receive data-free hints after commit, without bell rows or popups. Transfer hints also refresh the old team so it loses removed counts.
- Local QC accounts are omitted from people choices. Green theme retains the approved token palette and green table-card headers.
