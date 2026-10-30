# Apex OS — Attendance Architecture Review

```
Status:       Point-in-time
Date:         2026-10-30
Scope:        Attendance/leave/employee data model vs 22 Oct workbook, 29 Oct template, 17 Oct rulebook and 27-28 Oct policy changes
Environment:  LOCAL (read-only; no database access)
Branch:       main (github/main)
Commit:       1e653eb8
Owner:        GuruRagvesh
```

**Date:** 30 Oct 2026 · **Code reference:** `github/main` @ `1e653eb87c05643f42c474fae1f531bcd408a73d` (PR #170, 2026-10-30 15:14 IST)
**Mode:** Read-only. No source, database, migration, commit, push or deploy action was taken. No secrets or employee personal data are reproduced.

**Evidence tags**
- **[V] Verified** — read directly in the current code, schema, migration or document named.
- **[H] Historically documented** — stated in handover/backup/rulebook material; not re-checked against a live system.
- **[I] Inferred** — reasoned from verified evidence; not directly observed.
- **[U] Unresolved** — cannot be determined without production access or a business decision.

**Sources read**
| Source | Role |
|---|---|
| `TechnoEdge_Apex_OS_Master_Business_Rulebook_v1.md` (OneDrive `downloads`, 17 Oct, decisions D1–D33, TP1–TP12) | Documented business decisions |
| `Apex_OS_Attendance_Parameters_3_Sheets (1).xlsx` (22 Oct, 83 parameters) | Workbook definitions |
| `Apex_OS_Final_Two_Sheet_Attendance_Template.xlsx` (29 Oct, 24 daily + 20 monthly columns) | Latest output template |
| `backend/prisma/schema.prisma` (106 models), migrations `20261021…`–`20261028…` | Implementation / migrations |
| `leave-rules.ts`, `leave-balance.service.ts`, `daily-attendance-evaluator.service.ts`, `refined-attendance-policy.ts`, `refined-policy-rules.spec.ts`, import and payroll report services | Implementation |

**Policy document behind 27–28 Oct changes:** code cites `Policies_Refined.docx` (`refined-attendance-policy.ts:14`, migration `20261027113000` header). **Not found** in the repo, its history, the OneDrive folder, the Oct 22 backup, or (per the user's own search, 30 Oct) connected OneDrive/SharePoint. **[V]/[H]** The only policy document found is the 17 Oct rulebook, which it contradicts in several places.

## 0. Policy provenance (updated 30 Oct after PR review)

| Attribute | Status | Evidence |
|---|---|---|
| Policy document `Policies_Refined.docx` | **UNVERIFIED — not located** | Cited in code only |
| Policy approver | **UNVERIFIED** | No HR approval record found |
| Approval date | **UNVERIFIED** | — |
| Effective date | **UNVERIFIED** | Code applies thresholds through effective-dated `AttendancePolicy` rows; migration D1 has no date filter |
| Retroactive applicability | **UNVERIFIED** | Implemented as "all history" (PR #159/#160); not authorized by any policy document found |
| Payroll-closed-period treatment | **UNVERIFIED** | Migration D1 includes locked/finalized rows; rulebook TP11/§20 forbids automatic change |

**What the PR record does establish [V, read via public GitHub API]:**
| PR | Merged | Record |
|---|---|---|
| #154 `codex/staging-refined-workforce-policies` → staging | 27 Oct 09:06 UTC | Summary: "apply refined attendance, leave, correction, comp-off, notice-period, and immutable employee-ID rules". Review **APPROVED** by repository reviewer A: "done". |
| #158 staging → main ("promote validated staging … 27 October 2026") | 27 Oct 13:45 UTC, merged by repository reviewer A | Marked **HIGH risk — attendance/authentication/schema/payroll-adjacent**; lists 13 new migrations incl. `20261027113000_refined_policy_rules`; body says "Do not merge until the owner approves". |
| #159 elapsed-time policy and historical repair → main | 28 Oct 06:30 UTC, merged by repository reviewer A | Summary includes "classify all sub-540-minute non-leave days as Short Hours", "backfill historical credits", "repair qualifying historical attendance rows". Review **APPROVED** by repository reviewer A: "go for it…", citing employees' incorrect late marks on the calendar. **Body states the migration "must be applied later as a separate, explicitly approved production operation after backup and database identity verification."** |
| #160 main → staging sync | 28 Oct 09:36 UTC | "Elapsed-time policy applied to all history, with tests". |

These are **code-review and merge authorizations**. They are **not** evidence of an HR/payroll policy approval, and the #159 approval comment addresses late-mark display, not pay deductions or payroll recalculation. Merging #159 explicitly did **not** authorize running its migration. Historical payroll recalculation is therefore **not approved** on the evidence available.

**Inferred deployment risk [I]:** #158 put code on `main` that reads columns added by its 13 migrations (e.g. `AttendancePolicy.halfDayMaximumMinutes`, `shortDayPayDeduction`). If Render deployed that build and those migrations were *not* applied, Prisma reads of `attendance_policies` would fail at runtime; if production works normally, the migrations were probably applied by someone. Either way the production migration state is **[U]** and must be checked (read-only) once credentials are authorized.

---

## 1. Prioritized discrepancy report

### P0 — Pay-affecting changes to historical and closed records

| # | Finding | Conflicts with | Tag |
|---|---|---|---|
| D1 | Migration `20261028120000_correct_attendance_window` UPDATEs **every** `daily_attendance` row with a punch pair and no approved correction, with **no date filter**, and **deliberately includes locked/finalized and imported rows** (lines 33–35). It sets `status='PRESENT'` (erasing stored LATE/LATE_EXEMPTED), recomputes `lateMinutes`, sets `leaveDeducted=0`, sets `lwpDeducted=⅓` for spans <540 min, sets `evaluatorVersion=3`, nulls `sourceFingerprint`. It does **not** increment `revision` and writes no audit row. | Rulebook TP11/§20 (finalized/payroll-closed never changed automatically), §21/D13 (imports never overwrite), §26, §41, §45; workbook #51 ("Protect Sept 2026 closed payroll"); evaluator's own comment at line 725–727 ("later policy changes never rewrite a historical result") | Code [V]; production applied? **[U]** |
| D2 | Live evaluator (`daily-attendance-evaluator.service.ts:728–759`): every complete punch day <540 min becomes `PRESENT` + `REFINED_SHORT_DAY` + **`lwpDeducted = ⅓` automatically**. This path bypasses `insufficientHoursAction = REQUIRE_REVIEW` and `automaticHalfDayEnabled = false`; a punched HALF_DAY outcome is no longer produced (a 270-min half day is now a ⅓ deduction, not 0.5). | Rulebook D8/§15, D3/§27 (HALF_DAY = 0.5, 270 target), §34 (no financial penalty without an approved rule), §45 (LWP needs HR evidence/approval) | [V] code; approval [U] |
| D3 | Same migration back-fills `comp_off_credits` (180 min each, `AVAILABLE` if within 30 days) for **every** historical work-session day spanning ≥12 h. Model default `creditMinutes` is 540, backfill uses 180. | Rulebook §32 & KPI table (extra presence is not compensatory by default); no rulebook decision authorizes automatic comp-off | [V] code; approval [U] |

### P1 — Leave model and policy-source conflicts

| # | Finding | Conflicts with | Tag |
|---|---|---|---|
| D4 | **Single 14-day paid pool.** `leave-rules.ts`: all CASUAL/SICK/EMERGENCY/ANNUAL/OTHER map to `ANNUAL`; `allocationFor()` returns `LeavePolicy.totalPaidLeaves` (Int, default 14). New requests limited to ANNUAL/COMP_OFF/UNPAID. **No proration, no intern rule, integer entitlement.** Historical CL/SL/Emergency rows now consume one pool at read time. | D31–D32 (12 CL + 2 EL employees, prorated separately; interns 1 CL/month prorated), D33 (decimal precision), §41 (no retroactive rewrite of leave/balance), §48–49 | [V] code; approval [U] |
| D5 | **No leave ledger / balance table.** Balance = `allocation − approved − pending`, computed live from `leave_requests` (`LeaveBalanceResult`). Settlement fields on `LeaveRequest` (`paidDays`, `unpaidDays`, `fundingOutcome`, legacy `fundingBucket`). Only `CompOffCredit` is ledger-like. **Confirmed architectural gap** for: accrual/proration events, opening balances, carry-forward/lapse, HR adjustments, as-of-month-end balances, closed-period protection. **Handled elsewhere** for: consumption (approved requests) and comp-off. | Workbook #77–81 ("Ledger gap"), rulebook D33, §47–49 | [V] |
| D6 | **Schema ↔ database drift.** `schema.prisma` declares `AttendancePolicy.lateArrivalBoundaryMinutes @default(780)`; migration `20261028120000` sets the DB default to **630**. The next `prisma migrate dev` would generate a migration reverting it. | Migration integrity | [V] |
| D7 | **Late cutoff in four places:** `ShiftPolicy.startTime + graceMinutes` (normalized by migration), `AttendancePolicy.lateArrivalBoundaryMinutes`, `LeavePolicy.firstHalfInLatest` ("10:30"), settings `tlTiming.entryEnd`; plus hard-coded `TIME '10:30:00'` in the migration. Behaviour today is 10:30:00 inclusive (tested in `attendance-console.spec.ts:778–779`). | D6 (single fixed company-wide cutoff) | [V] |
| D8 | **Half-day target ambiguity.** `AttendancePolicy.halfDayMaximumMinutes = 270` (a *maximum*), `LeavePolicy.firstHalfRequiredPresenceMinutes = 240`, refined classifier ignores both. | D8 (270 *target* for finalized HALF_DAY); workbook #32 "Config mismatch" | [V] |

### P2 — Identity, employment history, data semantics

| # | Finding | Tag |
|---|---|---|
| D9 | Apex User ID = `User.employeeId String? @unique`. Nullable. `payroll-aggregation.ts:134` displays `employee.employeeId ?? employee.id` — i.e. **falls back to the internal key**, contrary to workbook #1. Import resolves by `UPPER(trim(rawEmployeeId))` against `employeeId`, while the unique constraint is case-sensitive. | [V]; case-collision risk [I] |
| D10 | **Three competing employment-date sources:** `User.joiningDate` / `User.lastWorkingDate`, `EmploymentPeriod.startDate/endDate`, `ExitCase.lastWorkingDay`. The import service and payroll population read the `User.*` columns; the workbook names `employment_periods` as authority. | [V] |
| D11 | `EmploymentPeriod` has no non-overlap constraint, no "HR-verified" flag/source (workbook #8 "MIN(verified …)"), `startReason` has no intern-conversion value (D20), `endReason` has no RETIREMENT (D19). | [V] |
| D12 | Employee type has **no history**: `User.employmentType` free-text String default "Full-time". Notice periods key off this string (`refined-policy-rules.spec.ts:26`). Effective-dated classification required by D20, §48. | [V] |
| D13 | Reporting manager stored twice: `HierarchyAssignment` (effective-dated) and `EmployeeAttendanceProfile.reportingManagerId`. | [V] |
| D14 | Attendance exemption reason and approver/time are **missing**; profile `effectiveFrom/To` describe the profile, not the exemption. | [V] |
| D15 | `DailyAttendance.workedMinutes`, `breakMinutes`, `lateMinutes` are `Int NOT NULL DEFAULT 0` — "not measurable" cannot be stored as null. Evaluator computes presence as nullable but does not persist it. | [V] |
| D16 | `actualPresenceMinutes` is **not persisted**; derivable from `punchOutAt − punchInAt`. | [V] |
| D17 | `DailyAttendanceStatus` mixes outcomes and overlays (LATE, LATE_EXEMPTED, MISSING_PUNCH, PENDING_REGULARIZATION, GEO_MISMATCH, FACE_MISSING alongside PRESENT/HALF_DAY/ABSENT/LEAVE/LWP/WEEKLY_OFF/HOLIDAY). Refined path keeps PRESENT; legacy path (no punch pair) can still write LATE. | [V] |
| D18 | No `finalizedById`; only `evaluatedAt` / `lockedAt`. | [V] |
| D19 | Working calendar duplicated in code: `isStandardScheduledWorkingDay()` (leave-rules) and a hard-coded 2026 holiday list in `leave-balance.service.ts` used when the V2 leave-authority flag is off, alongside the `Holiday`/`WeeklyOffPolicy`/`BusinessDayOverride` tables. | [V]; which flag value is live [U] |

### P3 — Template, process, documentation

| # | Finding | Tag |
|---|---|---|
| D20 | 29 Oct template drops Department, Designation, Employee Type, Minutes Late, Late Days, Leave Deducted/LWP, Comp Off, Missing Punch; it keeps "Attended Day Fraction" (0/0.5/1), which presumes HALF_DAY semantics now replaced in code (D2). No short-day deduction column. | [V] |
| D21 | Policy-changing commits carry no decision record or link to an approval; the cited policy document is not stored anywhere reachable. | [V] |
| D22 | Some data migrations embed organization-specific reporting assignments (named by person in the migration folder name). Data changes in schema migrations bypass review tooling. | [V] |
| D23 | Historical-import manifests in OneDrive (`…production_DRYRUN/PREAPPLY/STEPB.csv`) indicate a production historical import was at least staged. D1 would have recomputed any imported punch rows that lack `lastRegularizationId`. | Manifests [H]; impact [I]; extent [U] |

### 1A. D1–D4 / D8 — rulebook vs code vs PR record

Rulebook = documented decision **[H]** (17 Oct, decision status [A]/[R] as labelled in the rulebook). Code = **[V]** at `1e653eb8`. PR = **[V]** public GitHub record. Verdict uses only this evidence.

| Item | 17 Oct rulebook | Code / migration (verified) | PR record | Verdict |
|---|---|---|---|---|
| **D1** Historical rewrite | TP11/§20 [A]: finalized, approved, corrected and payroll-closed records never changed automatically. §21 D13 [A]: imports never auto-overwritten. §26 [R], §78 [G]: historical reprocessing needs an approved controlled process; no retroactive writes. | `20261028120000` updates all punch-pair rows without a date filter, including locked/finalized/imported; sets status, lateMinutes, leaveDeducted, lwpDeducted; no revision/audit. Excludes rows with `lastRegularizationId`. | #159 describes "repair qualifying historical attendance rows"; states the migration requires a **separate explicitly approved production operation**. | **Conflicts with documented decisions. Not approved for production.** Production application status [U]. |
| **D2** Short day ⅓ pay deduction | D7/D8 [A]: 540 full-day target; finalized HALF_DAY has a 270 target and counts 0.5 (D3). §34 [R]: no financial penalty without an approved rule. §45 [G]: LWP/payroll consequences need HR evidence and approval. | Every complete punch day < 540 min → `PRESENT`, `REFINED_SHORT_DAY`, `lwpDeducted = ⅓` (policy default), with no review; overrides `insufficientHoursAction = REQUIRE_REVIEW`. | #159: "classify all sub-540-minute non-leave days as Short Hours". No mention of pay deduction approval. | **Conflicts with D3/D8 and §45. Policy basis UNVERIFIED.** Live in production only if the #158/#159 build is deployed [U]. |
| **D3** Automatic comp-off backfill | §32 & KPI table [A]/[R]: extra presence is tracked separately and is not overtime/compensatory pay by default. No decision authorizing automatic comp-off. | Migration inserts a 180-minute credit for every historical day with ≥ 720 min span; 30-day expiry. | #159: "720+ elapsed-minute days eligible for minute-based comp-off and backfill historical credits". | **No documented basis. UNVERIFIED.** |
| **D4** Leave entitlement | D31–D32 [A]: from 1 Apr 2026, employees 12 CL + 2 EL, prorated separately by verified active days; interns 1 CL/month prorated. D33 [A]: decimal precision. §41 [A]: no retroactive rewrite of leave/balances. | Single `ANNUAL` pool = `LeavePolicy.totalPaidLeaves` (Int, 14); all historical paid types consume it at read time; no proration, no intern rule; new requests only ANNUAL/COMP_OFF/UNPAID. | #154: "apply refined … leave … rules"; test commit `a7ee4e11`: "Casual, Sick and Emergency are retired … every paid bucket now resolves to the 14-day annual allocation". | **Conflicts with D31–D33. UNVERIFIED.** The annual total (14) matches 12 + 2, but separation, proration and intern treatment are absent. |
| **D8** Half-day target | D8 [A]: every finalized HALF_DAY → 270-minute presence target. | `AttendancePolicy.halfDayMaximumMinutes = 270` (stored, not used by the refined classifier); `LeavePolicy.firstHalfRequiredPresenceMinutes = 240`; punched days never become HALF_DAY in the refined path. Approved half-day *leave* is preserved per #159. | #159: "preserving approved half-day leave". | **Partially consistent** (approved half-day leave kept); **attendance HALF_DAY outcome no longer produced from punches** — conflicts with D3/D8. |

---

## 2. Parameter-by-parameter mapping (83 workbook parameters)

Mapping: **Direct** (column exists), **Derived** (computed from existing columns), **Missing**, **Ambiguous** (more than one source or semantics differ). All schema facts below are [V] against `1e653eb8`.

### Sheet 1 — Employee & Policies (1–33)
| # | Parameter | Model.field : type | Mapping | Note |
|---|---|---|---|---|
| 1 | Apex User ID | `User.employeeId : String? @unique` | Direct | Nullable; users.id fallback in payroll export (D9) |
| 2 | Internal User ID | `User.id : String @default(cuid())` | Direct | |
| 3 | Employee Name | `User.name : String` | Direct | Not unique |
| 4 | Employee Type | `User.employmentType : String?` | Ambiguous | No history (D12); `EmployeeAttendanceProfile.category` is a different concept |
| 5 | Designation | `User.designation : String?` | Direct | No history |
| 6 | Department at Date | `User.departmentId`, `DepartmentTransfer(effectiveAt, effectiveOn, status)`, `UserDepartmentMembership` | Derived | As-of resolver not verified |
| 7 | Employment Period ID | `EmploymentPeriod.id : String` | Direct | |
| 8 | Original Joining Date | MIN(`EmploymentPeriod.startDate`) | Ambiguous | No verified flag; competes with `User.joiningDate` (D10) |
| 9 | Joining / Rehire Date | `EmploymentPeriod.startDate : DateTime` | Direct | |
| 10 | Leaving Date | `EmploymentPeriod.endDate : DateTime?` | Ambiguous | Also `User.lastWorkingDate`, `ExitCase.lastWorkingDay` |
| 11 | Start Reason | `EmploymentPeriod.startReason : EmploymentStartReason` | Direct | NEW_HIRE/REACTIVATION/REHIRE/LEGACY_BACKFILL; no conversion value |
| 12 | Employment Status | `User.employmentState : EmploymentState?` + periods | Derived | SCHEDULED_TO_JOIN/ACTIVE/DEACTIVATED/ARCHIVED |
| 13 | Exit Reason | `EmploymentPeriod.endReason : EmploymentEndReason?`, `ExitCase` | Direct | No RETIREMENT value |
| 14 | Reporting Manager Apex ID | `HierarchyAssignment.assigneeUserId → User.employeeId` | Ambiguous | Also `EmployeeAttendanceProfile.reportingManagerId` (D13) |
| 15 | Team Lead Apex ID | `HierarchyAssignment` (role) → `User.employeeId` | Derived | |
| 16 | Assignment From | `HierarchyAssignment.effectiveFrom : DateTime` | Direct | |
| 17 | Assignment Through | `HierarchyAssignment.effectiveTo : DateTime?` | Direct | |
| 18 | Attendance Required | `EmployeeAttendanceProfile.attendanceRequired : Boolean = true` | Direct | |
| 19 | Exemption From | `EmployeeAttendanceProfile.effectiveFrom` | Ambiguous | Profile validity ≠ exemption validity |
| 20 | Exemption Through | `EmployeeAttendanceProfile.effectiveTo` | Ambiguous | Same |
| 21 | Exemption Reason | — | Missing | D14 |
| 22 | Exemption Approved By/At | — (`updatedById` only) | Missing | D14 |
| 23 | Business Date | `DailyAttendance.date`; TVAService | Derived | Asia/Kolkata |
| 24 | Financial Year | `AttendancePolicy/LeavePolicy.financialYear : String`; TVAService | Derived | |
| 25 | Scheduled Working Day | `WeeklyOffPolicy`, `Holiday`, `BusinessDayOverride` | Derived | Also hard-coded in code (D19) |
| 26 | Attendance Eligible Day | periods + profile + calendar | Derived | Not stored |
| 27 | Calendar Day Type | `DailyAttendance.status` (WEEKLY_OFF/HOLIDAY), `holidayId`, `weeklyOffPolicyId`, `businessDayOverrideId` | Derived | |
| 28 | Shift Policy ID/Version | `DailyAttendance.shiftPolicyId : String?`, `shiftPolicyVersion : Int?` | Direct | |
| 29 | Attendance Policy ID/Version | `DailyAttendance.attendancePolicyId`, `attendancePolicyVersion : Int?` | Direct | Legacy `policyVersion : String?` also present |
| 30 | Late Cutoff | `ShiftPolicy.startTime+graceMinutes`, `AttendancePolicy.lateArrivalBoundaryMinutes`, `LeavePolicy.firstHalfInLatest` | Ambiguous | Four sources; drift (D6, D7) |
| 31 | Full-Day Required Presence | `AttendancePolicy.minimumWorkingMinutes = 540`, `ShiftPolicy.minimumWorkingMinutes = 540` | Direct | Two sources |
| 32 | Half-Day Required Presence | `AttendancePolicy.halfDayMaximumMinutes = 270`; `LeavePolicy.firstHalfRequiredPresenceMinutes = 240` | Ambiguous | D8 |
| 33 | Policy Resolution State | evaluator context; `LeaveRequest.setupStatus`, `AttendancePunchEvidence.policyContextStatus` | Ambiguous | Not stored on `daily_attendance` |

### Sheet 2 — Daily Attendance (34–52, 59, 62, 63, 71–75)
| # | Parameter | Model.field : type | Mapping | Note |
|---|---|---|---|---|
| 34 | Daily Record ID | `DailyAttendance.id`, `@@unique([userId, date])` | Direct | |
| 35 | Official Status | `DailyAttendance.status : DailyAttendanceStatus` | Ambiguous | 13 values mixing outcome/overlay (D17) |
| 36 | Evaluation State | `DailyAttendance.evaluationState` | Direct | CALCULATED/NEEDS_REVIEW/FINALIZED |
| 37 | Punch In | `punchInAt : DateTime?`, `punchInEvidenceId` | Direct | |
| 38 | Punch Out | `punchOutAt : DateTime?`, `punchOutEvidenceId` | Direct | |
| 39 | Actual Presence Minutes | — (punchOut − punchIn) | Derived | Not persisted (D16) |
| 40 | Work Minutes | `DailyAttendance.workedMinutes : Int = 0`; `WorkSession.totalWorkMinutes` | Direct | Non-null (D15) |
| 41 | Break Minutes | `DailyAttendance.breakMinutes : Int = 0`; `WorkSession.totalBreakMinutes`; `BreakLog` | Direct | Non-null |
| 42 | Minutes Late | `DailyAttendance.lateMinutes : Int = 0` | Direct | Non-null; history recomputed by D1 |
| 43 | Missing Punch | `exceptionFlags : String[]`; status MISSING_PUNCH | Ambiguous | Two encodings |
| 44 | Auto Closed | `WorkSession.autoClosed : Boolean`, `autoClosedAt` | Direct | |
| 45 | Punch Event | `AttendancePunchEvidence.id`, `type : PunchType`, `serverOccurredAt` | Direct | Append-only intent |
| 46 | Punch Source | `AttendancePunchEvidence.source : PunchSource` | Direct | |
| 47 | Photo Reference | `photoObjectKey : String?`, `photoAssetId : String?` | Direct | |
| 48 | GPS / Accuracy | `latitude`, `longitude`, `accuracyMeters`, `altitudeMeters : Float?` + status enums | Direct | |
| 49 | Source / Exception Flags | `exceptionFlags`, evidence `source` | Direct | |
| 50 | Regularization | `AttendanceRegularization.status`; `DailyAttendance.lastRegularizationId` | Direct | |
| 51 | Revision / Locked | `revision : Int`, `locked : Boolean`, `lockedAt` | Direct | D1 bypasses both |
| 52 | Pending Review / Dispute | `evaluationState`; regularization status | Derived | No dispute entity |
| 59 | Verified Coverage / Provisional | counts over evaluationState | Derived | |
| 62 | Employee Remarks | `WorkdayNote.content`; `AttendanceRegularization.reason` | Ambiguous | Link to day not by date key |
| 63 | Daily Data Source | evidence `source`; `AttendanceRegularization.entrySource` | Derived | |
| 71 | Finalized By / At | `evaluatedAt`, `lockedAt` only | Missing | Actor missing (D18) |
| 72 | Leave Request ID | `DailyAttendance.leaveRequestId`; `LeaveRequest.id` | Direct | |
| 73 | Leave Type | `LeaveRequest.type : LeaveType` | Ambiguous | Pool makes type non-governing (D4); no EARNED |
| 74 | Leave Approval Status | `LeaveRequest.status`, `approvalStage` | Direct | |
| 75 | Approved Leave Fraction | `LeaveRequest.isHalfDay`, `halfDaySession`; `DailyAttendance.leaveDeducted : Float` | Derived | |

### Sheet 3 — Monthly & Leave (53–58, 60, 61, 64–70, 76–83)
| # | Parameter | Source | Mapping | Note |
|---|---|---|---|---|
| 53 | Attendance Credit Fraction | status + half-day split | Derived | Conflicts with short-day model (D2) |
| 54 | Eligible/Finalized/Unresolved Days | eligibility + evaluationState | Derived | `AttendanceMonthClose.unresolvedDays` stores the company total only |
| 55 | Present/Half/Absent Days | `DailyAttendance.status` | Derived | HALF_DAY no longer produced from punches |
| 56 | Attendance % | derived | Derived | |
| 57 | Presence Completion % | derived from 39 + 31/32 | Derived | Depends on D8 |
| 58 | Punctuality % | derived from 37 + cutoff | Derived | |
| 60 | Extra / Shortfall Minutes | derived | Derived | Comp-off backfill (D3) treats extra as credit |
| 61 | Month Close Status | `AttendanceMonthClose.status : MonthCloseStatus` | Direct | OPEN/REVIEWING/FINALIZED/SENT; company-wide (`month` unique) |
| 64 | Reporting Month | derived | Derived | |
| 65 | Scheduled Working Days | derived from 25 | Derived | |
| 66 | Approved Leave Days | derived from leave requests | Derived | |
| 67 | Total Presence Minutes | Σ of 39 | Derived | |
| 68 | Total Work Minutes | Σ `workedMinutes` | Derived | Zero-default contaminates sums (D15) |
| 69 | Total Break Minutes | Σ `breakMinutes` | Derived | Same |
| 70 | Late Days | count `lateMinutes > 0` | Derived | |
| 76 | CL FY Entitlement | `LeavePolicy.totalPaidLeaves : Int = 14`; legacy `casualLeaveAllocation = 10` | Ambiguous | Pool replaces CL (D4) |
| 77 | CL Used | Σ approved requests | Derived | No ledger |
| 78 | CL Available | allocation − approved − pending | Derived | Live, not as-of month-end |
| 79 | EL FY Entitlement | — | Missing | No EARNED type or allocation |
| 80 | EL Used | — | Missing | |
| 81 | EL Available | — | Missing | |
| 82 | LWP Days | `DailyAttendance.lwpDeducted : Float`; `LeaveRequest.unpaidDays` | Ambiguous | Now auto-populated at ⅓ per short day (D2) |
| 83 | Pending Leave / Funding Review | `LeaveRequest.status`, `fundingOutcome`, `evidenceDueOn`, `reviewDueOn` | Derived | |

**Totals (83):** Direct 32 · Derived 30 · Ambiguous 15 · Missing 6. [V]

### 29 Oct template columns not covered by the 83 parameters
Daily: *Required Presence Minutes* (→ #31/#32), *Presence Completion %* (daily version of #57), *Punctuality Verification Status*, *Attendance Dispute Status*, *HR Review Status* — all Derived; dispute has no entity. Monthly: *Verified Attendance Coverage %* (#59), *Provisional Reporting Flag*, *Pending Attendance Disputes* — Derived. [V]

---

## 3. Stored vs derived vs imported vs history-maintained

| Class | Data | Tag |
|---|---|---|
| **Store (source of truth, append-only)** | Punch evidence (time, type, source, photo ref, GPS, device), work sessions/breaks, leave requests and decisions, regularization requests/decisions, employment periods, hierarchy assignments, department transfers, policy versions, month-close records, import batches/rows | [V] tables exist |
| **Store (evaluated, versioned)** | Daily official outcome, evaluation state, policy versions used, lock/revision, deductions — with actor and reason per revision (actor **missing**, D18) | [V] |
| **Derive (never store as authority)** | Business date, FY, scheduled/eligible day, presence minutes, late minutes, fractions, all monthly KPIs, coverage/provisional flags, balances as-of date | [V] code derives; [I] presence/late should be derivable rather than overwritten |
| **Import (with provenance)** | Pre-Apex historical attendance (Apr–Oct 2026 dataset), HR-supplied employment dates, opening leave balances | Pipeline exists [V]; opening balances have **no table** (D5) |
| **Maintain through history (effective-dated)** | Employee type (**missing**, D12), department (exists), manager/TL (exists, duplicated D13), attendance exemption (incomplete D14), policies (exists), leave entitlement (no ledger D5) | [V] |

---

## 4. Employee identification

- **Visible employee code = `User.employeeId`**; **join key = `User.id`**; every attendance/leave/evidence table joins on `userId`. Matches the handover decision. [V]
- Employment periods hang off `userId` (`EmploymentPeriod.userId`, indexed `[userId, startDate]`); rehire creates a new period, identity unchanged. `ExitCase` links to a specific `employmentPeriodId`. [V]
- Gaps: nullable code (D9), internal-ID fallback in payroll export (D9), date duplication (D10), no overlap guard (D11). How many users lack a code: [U] (needs read-only DB).

---

## 5. Essential unresolved business decisions

1. **Is "Policies_Refined" approved HR policy, and from what effective date?** (14-day pool, short day with ⅓ deduction, automatic comp-off.) Approver, approval date and effective date are **UNVERIFIED**; PR approvals (#154, #159) are technical, not HR policy approval.
2. **May it apply before that date — in particular to finalized, locked or payroll-closed (September, SENT) months?** The rulebook says no; migration D1 says yes.
3. **Half-day:** does "short day ⅓ deduction" replace HALF_DAY (0.5 credit, 270-min target) for attendance % and reports, or do both exist?
4. **Leave:** single 14-day pool, or 12 CL + 2 EL with intern 1 CL/month — and is proration by active days still required?
5. **Employment dates:** confirm `employment_periods` as the single authority over `users.joiningDate/lastWorkingDate`.

Production facts needed (not business decisions): whether migration `20261028120000` (and the 13 migrations of #158) have been applied in production/staging (`prisma migrate status`, read-only) and, if so, row counts of `REFINED_SHORT_DAY` and `histco_` comp-off credits per month. **Not authorized yet** — no production credentials configured (30 Oct).

---

## 6. Environment state (verified 30 Oct 2026)

| Item | State |
|---|---|
| Repository root | `C:\src\nexus-app` |
| Branch / commit | `main` → tracks `github/main`, `1e653eb87c05643f42c474fae1f531bcd408a73d` |
| Working tree | Clean, level with upstream |
| Remotes | `github` = GuruRagvesh/apex-os (fetch only so far); `origin` = local mirror of the Oct 22 bundle (`C:\src\nexus-app.git`) |
| Git | 2.56.0.windows.3 — global `user.name`/`user.email` **not set**; credential helper = manager |
| Node / npm | v26.13.0 / 11.20.0 — repo declares no `engines`; Render's Node version unverified |
| Python | 3.13.14 (Microsoft Store build; cannot read the Temp scratch folder) |
| GitHub CLI | 2.103.3 installed, **not authenticated** |
| VS Code / Claude Code | 1.143.1 / 2.1.302 |
| psql, pg_dump, Docker, Prisma CLI | **Missing** |
| Dependencies | No `node_modules` (root, backend, frontend) — not installed |
| Local env files | No `backend/.env`, no `frontend/.env.local`, no `C:\src\_secrets` |
| GitHub repo visibility | Anonymous `ls-remote` succeeded → still **public** [V] |
| Render / Vercel / production DB / staging DB access | **Not connected** from this laptop |
| Cloudflare R2 backups, Cloudinary, Resend | **Not connected** |
| Encrypted confidential archive | **Empty** in OneDrive — prod dump, HR/payroll files, env files and AI history never uploaded [V]; old laptop status [U] |

Helper outside the repo: `C:\src\_tools\xlsx_dump.py` (stdlib-only workbook reader). Source workbooks were opened read-only and are unchanged.
