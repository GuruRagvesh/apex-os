# 07 — Reports, Calculations, Imports and Exports

Source paths are relative to `Pre_Sales_CRM/backend/src`. All calculations are done **in application memory** over a Prisma `findMany` of scoped leads with their children; there is no SQL aggregation. Apex must reproduce the same results first (decision 27); performance work comes after parity.

Common definitions:

- **Scope** (dashboard + analytics): `LeadScopeService.where` — SA/Admin all; MANAGER owner in actor's department; TL owner in actor's team; others own; `mode=personal` → own only (`leads/lead-scope.service.ts:7-25`). Soft-deleted leads excluded (`deletedAt: null`).
- **Timezone**: actor `timezone`, default `Asia/Kolkata`; ranges built with `date-fns-tz` `toZonedTime`/`fromZonedTime` (`dashboard/dashboard.service.ts:455-480`, `analytics/analytics.service.ts:1221-1234`). Week starts Monday.
- **Overdue follow-up**: `status = Pending` and `dueAt <= now − 5 minutes` (`leads/followup-logic.ts`).
- **Active deal (dashboard)**: stage not in Won, Lost, Closed, Cancelled. **Active deal (analytics)**: neither stage nor status in Won, Lost, Closed, Cancelled (`analytics.service.ts:1236-1241`).
- **Money visibility (dashboard only)**: deal value counted only if `actor.roleRank >= 70` or role TL or deal's lead owner is the actor; otherwise added as 0 (`dashboard.service.ts:72-73`).

Parity-test method for every calculation below: load the same anonymised staging copy into the source CRM and into Apex, call both APIs with the same mapped actor (one per role/scope), same `mode`, `dateRange` or `from/to`, and compare JSON field-by-field; differences must be zero or explained by an approved intended difference (e.g. Apex scope, decision 9).

## 1. Dashboard (`GET /dashboard/*`, `DashboardService`)

Query: `mode` (personal|team), `dateRange` (today|week|month|all). The lead set is filtered by `createdAt >= rangeStart` except where noted.

| ID | Metric | Formula | Models | Null / edge handling | Date rule | Apex target query |
| --- | --- | --- | --- | --- | --- | --- |
| D01 | totalLeads | count(scoped leads created in range) | Lead | — | createdAt in range | same scoped `findMany` / `count` |
| D02 | activeLeads, activeLeadsPercentage | stage ∉ {Closed, Invalid, Hold}; % = round(active/total·100), 0 if total 0 | Lead | divide-by-zero → 0 | same | same |
| D03 | newLeads | createdAt ≥ now − 7 days (rolling, **not** the selected range) | Lead | — | rolling 7 days in UTC | same |
| D04 | conversionRate | round(leads with ≥ 1 deal stage Won / total · 100) | Lead, Deal | 0 if none | lead createdAt in range | same |
| D05 | opportunityPipeline | count(active deals) | Deal | — | lead createdAt in range | same |
| D06 | opportunityValue, activeDeals.value | Σ active deal value (money-visibility rule) | Deal | Decimal → Number | same | Decimal sum, same rule |
| D07 | revenue | Σ value of deals stage Won (money rule) | Deal | — | lead createdAt in range (not `wonAt`) | same |
| D08 | requirementsCaptured.total | leads with ≥ 1 requirement or stage Level 4(A) | Lead, Requirement | — | lead in range | same |
| D09 | requirementsCaptured.new / inProgress / converted | status = "New Requirement" / ∉ {New Requirement, Deal} / = "Deal" | Requirement | — | lead in range | same — **note** new requirements are created as "Requirement Received", so they count as inProgress, never new (TQ-12) |
| D10 | leadFunnel | 7 groups: Created/Cold; Level 0/0(A)/1/1(A); Level 2; Level 3/3(A); Level 4/4(A)/4(B); Level 5/6; Closed/Invalid/Hold; bottleneck = first open group with max count > 0 (`dashboard.service.ts:483-510`) | Lead | — | lead in range | same |
| D11 | action board summary: callsDue, followupsDue, followupsOverdue, meetingsToday, requirementsPending; workList; overdueFollowups | over **all** scoped leads (range ignored; personal mode also includes leads where actor authored a follow-up/requirement): for each Pending follow-up, overdue or due today (actor TZ) → counted; `type` contains "call" → callsDue; today and contains "meet" → meetingsToday; overdue list only where lead owner = actor; requirementsPending = requirements ∉ {Deal, Proposal} (personal: createdBy = actor) (`dashboard.service.ts:133-212`) | Lead, Followup, Requirement | — | today bounds in actor TZ | same |
| D12 | owner performance rows | per owner: leads; open deals; per follow-up creator: open follow-ups, risk += overdue; per requirement creator: requirements not Deal; risk += 1 for lead with no activities and stage ≠ Created; duplicateAttempts from `AuditLog(action='lead.create.duplicate_attempt', status FAILURE)` scoped by audit.view.* (`dashboard.service.ts:214-300`) | Lead, Followup, Requirement, LeadActivity, AuditLog | requirement without creator → owner row | lead range; audits createdAt ≥ rangeStart | needs legacy AuditLog imported |
| D13 | needs attention (max 20) | No Activity (no activities, stage ∉ Closed/Invalid/Hold/Created), Overdue Follow-up, … Payment Pending deal (`dashboard.service.ts:302-392`) | Lead, Followup, Deal | — | range ignored | same |

## 2. Analytics (`GET /analytics/*`, `AnalyticsService`, 1,493 lines)

Query (`dto/analytics-query.dto.ts`): `from`, `to` (required), `ownerId`, `departmentId`, `leadSource`, `employeeId`, `stages[]`. Period = [startOfDay(from), startOfDay(to)+1 day) in actor TZ; from > to → 400.

Role gates (inside the service, `assertAnalyticsRole`): overview SA, ADMIN; managers SA, MANAGER; lifecycle SA, MANAGER; drilldown depends on view; export SA, ADMIN, MANAGER (returns only the parts the role may see); MANAGER without department → 403 (`analytics.service.ts:1132-1219`). ADMIN cannot see managers/lifecycle (TQ-06).

| ID | Metric (overview) | Formula | Evidence |
| --- | --- | --- | --- |
| A01 | newClientsAdded | leads created in period | `analytics.service.ts:149-151` |
| A02 | newClientsApproached | Σ over leads created in period of engagement activities in period (activity type not in system set: Lead Created, Lead Updated, Status Changed, Owner Changed, Ownership Transfer Requested, Follow-up Added/Updated/Done, Requirement Added/Updated, Deal Added/Updated, Note) | lines 152-161; `analytics.constants.ts:37-51` |
| A03 | pipelineValue | Σ value of active deals on leads currently at Level 5 or Level 6 | lines 162-166, 290 |
| A04 | requirementsAdded | count of all requirements on scoped leads (no period filter) | line 167 |
| A05 | leadInformationRatio | average of per-lead completeness (23 optional fields; "-", "n/a", "na", "unknown" count as empty), rounded to 0.1 | `analytics-metrics.ts:49-84` |
| A06 | revenueAdded | Σ value of Won deals with `wonAt` in period | lines 168-172 |
| A07 | conversionRate | percentage(leads currently Level 5/6 or ever moved there by a Status Changed activity, all scoped leads), 1 decimal | lines 177-190; `percentage()` |
| A08 | activeLeads, stageDistribution (17 stages: count, % of total, requirements, average stage age days) | — | lines 300-325 |
| A09 | newBusinessVsRepeatBusiness, companyAnalysis, requirementContributors, companyWiseLeads | company key = `companyId` or normalized lower-case name (`analytics-metrics.ts:124-130`) | lines 190-330 |
| A10 | managers: per person — follow-up classes onTime / completedLate / overdue / missed (grace 5 min, missed after 24 h), connected calls (`stageDetails.callOutcome` not in not answered/busy/invalid number), meaningful activities (Call/Email/Meeting) | `analytics.service.ts:340-846`, `analytics-metrics.ts:86-117` |
| A11 | lifecycle: stage ages and transitions over period | lines 848-994 |
| A12 | drilldown: record lists behind any metric | lines 996-1130 |
| A13 | filter-options: owners, departments, sources, employees allowed for actor | lines 90-140 |

Scope: `analyticsScope = LeadScopeService.where(actor,'team')` plus `permittedTeamIds`/`permittedPeople` for managers (lines 1243-1290). Null handling: `leadScore ?? 0` in averages; `rating ?? 0`; empty sets → 0.

Apex today: `platforms/business/sales-crm/analytics` renders `AnalyticsHome`, `ReportsView`, `ScheduledReports` over `analytics-store` sample data — these are the source's **unused** screens. The production screen to port is `frontend/src/app/(protected)/analytics/components/production/AnalyticsWorkspace.tsx`.

## 3. Trainer matching calculation

`TrainerMatchingService` (`training-pipeline/trainer-matching.service.ts:92-300`): candidates = active, non-archived trainers; required technologies from the requirement; fuzzy/token skill match (`isSkillMatch`); trainers with zero matches excluded when technologies are given. `matchPercent = round(matched/required·100)`. `matchScore = tier (100,000 / 60,000 / 30,000 / 10,000 for 100% / ≥60% / ≥30% / >0%) + matchPercent·100 + 5,000 if previously empanelled for the client (ClientTrainer, approved mapping, or previousClients name) + rating·100 + experienceYears·10`. Rating = average TrainerFeedback rating (1 decimal) or `data.rating`. Sort: tier, matchPercent, empanelled, rating, experience, name. Top 10 persisted (replace all). Parity test: recompute in Apex for every migrated requirement and compare rank lists.

## 4. Lead list statistics

`frontend/src/app/(protected)/leads/components/LeadStats.tsx` computes counts over the loaded page client-side. Apex `platforms/business/sales-crm/leads/frontend/api/lead-calculations.ts` has its own `getLeadsStats`; parity check against the same list response.

## 5. Imports

| ID | Import | Format and columns | Validation | Batch history | Evidence |
| --- | --- | --- | --- | --- | --- |
| IM01 | Lead CSV (`POST /leads/import`, Topbar) | CSV, headers lower-cased: company, poc, designation, email, phone, alternate_phone, location, linkedin, website, source, priority, entry_type, headquarters, department, company_size, industry, service_interest, technologies (comma list), group_owner, initial_notes, lead_score, tags (comma list), gender, age, customer_segment, partner_name, qualification_result, branch, income_range | `.csv`; ≤ 5 MB; ≤ 1,000 rows; `CreateLeadDto` with whitelist; duplicate identity rejected per row; errors `{row: index+2, message}` | **none** — only a response `{rowsTotal, rowsSucceeded, rowsFailed, status, errors}` | `leads/lead-import.service.ts:15-125` |
| IM02 | Master data in browser (Database → Import) | `.csv`, `.xlsx`, `.xls` parsed with `xlsx`; columns per collection schema `lib/database-schema.ts` | client validation + duplicate modal; owner forced to current user if collection has `owner_id` | **none**; one POST per row | `database/page.tsx:293-309`, `ImportDataModal.tsx` |
| IM03 | Master data CSV endpoint (`POST /database/:collection/actions/import`) | CSV with headers matching collection fields | ≤ 5 MB; `.csv`; name ≤ 200; ≤ 5,000 rows; owner must be assignable | `ImportBatch` (rowsTotal/Succeeded/Failed, status Completed/Partial/Failed, errors JSON) + `FileMetadata` + audit with SHA-256 checksum; history `GET .../import-history` (last 100) | `database/database.service.ts:307-414`; **not called by the UI** |
| IM04 | Ops scripts (not a product feature) | `backend/scripts/import_leads.ts`, `universal_import.ts`, `import-sample-trainers.ts`, `legacy_sourcing_backfill.ts` | — | — | listed for completeness; not migrated as features |

Apex target: one server-side import pipeline for IM01–IM03 that stores the file, writes `SalesCrmImportBatch` + row results, audits, and supports dry-run (decision 30).

## 6. Exports

| ID | Export | Format | File name | Columns | Log | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| EX01 | Master data | CSV, `\r\n` rows, union of row keys as header, ≤ 10,000 non-archived rows | `{collection}-{YYYY-MM-DD}.csv` | all API row fields | `DataExportLog` + audit `MASTER_DATA_EXPORT` | `database.controller.ts:106-120`, `database.service.ts:416-440`; not called by UI |
| EX02 | Analytics | JSON `{filters, overview?, managerAnalysis?, leadLifecycle?, generatedAt}` | `crm-analytics-{from}-to-{to}.json` | — | none | `analytics.service.ts:1132-1160`, `AnalyticsWorkspace.tsx:1857` |
| EX03 | Report output (mock screens) | xlsx / pdf / share JSON from sample data | `{baseName}.xlsx`, `.pdf`, `{title}_share_package.json` | — | none | `lib/report-output.ts:68-220` — not a real export; drop |
| EX04 | Settings backup | JSON of localStorage settings | `salescrm-backup-{YYYY-MM-DD}.json` | — | none | `components/settings/BackupRestore.tsx:43` — replace with Apex backup-vault |

## 7. Reports count

Reports reproduced in Apex: 11 (D01–D13 grouped into 5 dashboard reports: summary, action board, owner performance, needs attention, funnel; analytics overview, managers, lifecycle, drilldown, filter options; lead stats). Imports: 3 product imports (IM01–IM03). Exports: 4 (2 real, 2 to replace/drop).
