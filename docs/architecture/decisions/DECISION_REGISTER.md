# Decision Register

```
Status:       Canonical
Date:         2026-10-30
Scope:        Business and architecture decisions that govern Apex OS behaviour
Environment:  N/A
Branch:       docs/knowledge-base-recovery
Commit:       1e653eb8 (base)
Owner:        GuruRagvesh
```

One place to look up what has been decided, by whom it is evidenced, and whether
the code matches. A merged pull request is a **code-review** approval; it is not
recorded here as a business decision unless an authoritative business record
exists.

**Evidence levels:** **Approved** (explicit user/HR decision on record) ·
**Historically documented** (stated in handover or prior AI-session material, not
re-verified) · **Unverified** (implemented or claimed, no authoritative approval
found).

**Primary source:** *TechnoEdge — Apex OS Master Business Rulebook v1.0*, 17 Oct
2026 (decisions D1–D33, TechnoEdge policies TP1–TP12). The file is held outside
the repository (company OneDrive, `downloads/TechnoEdge_Apex_OS_Master_Business_Rulebook_v1.md`).
It should be committed under `docs/product/` once the owner confirms it contains
no restricted content.

---

## 1. Attendance

| ID | Decision | Evidence | Code at `1e653eb8` |
| --- | --- | --- | --- |
| D1 | Financial year April–March; monthly = calendar month; daily = IST business date | Approved (rulebook) | Matches (`TVAService`) |
| TP1–TP2 | Working days Mon–Fri + 1st/3rd/5th Saturday | Approved | Matches (`isStandardScheduledWorkingDay`, weekly-off policies) |
| D5, TP5 | Eligibility from each employee's effective calendar, shift, policies and employment dates | Approved | Partially (policy/profile tables exist; employee type has no history) |
| D6 | Late cutoff fixed at **10:30:00 IST company-wide**; 10:30:00 is on time | Approved | Matches (tested) — cutoff stored in four places |
| D7 | Full day = **540 min presence**, punch-out minus punch-in **including breaks** | Approved | Matches |
| D8 | Every finalized HALF_DAY has a **270-min** target | Approved | **Conflicts** — refined path never produces HALF_DAY from punches |
| D2–D3 | Attendance %: PRESENT = 1, HALF_DAY = 0.5, full-day leave = 0 but in denominator | Approved | **Conflicts** with short-day model |
| D4 | Unresolved days excluded from denominators, metric marked Provisional | Approved | Derived in console |
| D12–D14 | Only finalized outcomes are authoritative; conflicts preserve Apex outcome; disputes do not change official outcome | Approved | Partially |
| TP11 | Finalized, approved, corrected and payroll-closed records **never changed automatically** | Approved | **Conflicts** — migration `20261028120000` |
| — | Meeting time is working time, not break time | Historically documented | Evaluator treats meetings as work |
| D9–D11, D15 | Presence completion, punctuality, half-day work + half-day leave = 0.5 + 0.5 | Approved | Derived |

## 2. Leave

| ID | Decision | Evidence | Code at `1e653eb8` |
| --- | --- | --- | --- |
| D30 | Leave cycle April–March | Approved | Matches |
| D31–D32 | From 1 Apr 2026: employees **12 CL + 2 EL**, prorated separately; interns **1 CL/month** prorated | Approved | **Conflicts** — single 14-day `ANNUAL` pool, no proration, no intern rule |
| D33 | Decimal precision internally; round display to 2 dp | Approved | **Conflicts** — `LeavePolicy.totalPaidLeaves` is Int |
| TP8–TP10 | Emergency leave provisionally protected 3 working days; late leave = review, no penalty; 3 consecutive unreported days = LWP trigger | Approved | Not fully reviewed |
| §41 | Policy changes never rewrite closed leave/balance records | Approved | At risk — pool applied to historical types at read time |

## 3. Employee identity and lifecycle

| ID | Decision | Evidence | Code at `1e653eb8` |
| --- | --- | --- | --- |
| — | **Apex User ID is the employee code** (`users.employeeId`); `users.id` is internal only | Approved (user) | Matches, but nullable and one payroll export falls back to `users.id` |
| TP12, D23 | Rehire = new employment period; joining and leaving dates inclusive | Approved | `EmploymentPeriod` exists |
| D24 | Missing employment dates never inferred | Approved | — |
| D16–D22 | Hiring/attrition definitions; intern conversion not a hire; transfers tracked separately; effective-dated department | Approved | Transfers effective-dated; employee type not |
| D25–D29 | Hierarchical RBAC on APIs, exports, photos and GPS; post-transfer/post-exit access limits | Approved | Not implemented as date-limited (see analytics review 2026-10-31) |
| H1 | **`HierarchyAssignment` is the single authority for Manager/Team Lead scope** in attendance, analytics and exports (effective-dated via `effectiveFrom`/`effectiveTo`; scopes EMPLOYEE/DEPARTMENT/COMPANY; roles TEAM_LEAD/MANAGER) | Approved (user, 2026-10-31) | **Not yet applied.** Already used by leave routing and correction authority; attendance console uses free-text `reportingManager`/`teamLeadName`, Team Insights uses `Team`/`TeamMember`, ticket analytics uses `managedDepartmentIds`. Table coverage in production unverified |

## 4. Personal-information change requests

| ID | Decision | Evidence |
| --- | --- | --- |
| 20 | Short audited reason required for employee- and HR-initiated changes | Historically documented |
| 21 | Official fields need HR approval; cosmetic fields editable directly; login email has a separate secure process | Historically documented |
| 22 | Deferred | Historically documented |
| 23 | Submit changed fields only | Historically documented |
| 24 | In-app record mandatory; popup/push per user preference | Historically documented |
| 25 | HR-initiated post-exit requests allowed, employee confirmation required | Historically documented |
| 26 | Fresh authentication for sensitive corrections only | Historically documented |

Implementation: migration `20261021113000_personal_information_change_requests` exists; conformance not reviewed.

## 5. Tickets and QC

| Decision | Evidence | Code at `1e653eb8` |
| --- | --- | --- |
| Execution SLA and review SLA are separate stages; execution stops on entering review | Historically documented | Fields `executionDueAt`, `reviewStartedAt`, `reviewDueAt` exist |
| Closed tickets do not show active overdue | Historically documented | Not verified |
| Blocked tickets: Option B, four fields, SLA paused while blocked | Historically documented | `isBlocked`, `blockedAt`, `blockedReason`, `blockedById` exist; pause behaviour not verified |
| Safe ticket unassign | Historically documented | Commit `bedae4a7` on `main` |
| Rejected corrected material returns through dedicated QC before manager re-approval; TL/PM selects the repeat-QC reviewer; failed repeat QC returns to the correcting employee; same reviewer rechecks | Historically documented | Not reviewed |

## 6. Unverified policy changes (27–28 Oct 2026)

Code cites `Policies_Refined.docx`; the document has not been located.
Approver, approval date, effective date, retroactive scope and treatment of
payroll-closed periods are all **Unverified**. PRs #154, #158, #159 and #160 carry
code-review approvals only; PR #159 states its migration requires a separate,
explicitly approved production operation.

| Change | Conflicts with |
| --- | --- |
| Days under 540 min → `REFINED_SHORT_DAY`, `lwpDeducted = ⅓`, no review | D3, D8, rulebook §34, §45 |
| Single 14-day paid leave pool | D31–D33 |
| Automatic comp-off for ≥ 720-min spans, with historical backfill | Rulebook §32 |
| Migration `20261028120000` rewrites all history including locked rows | TP11, D13, §26, §78 |

**Decisions still required from the owner/HR:** (1) is this policy approved and
from what date; (2) may it touch history or payroll-closed months; (3) does the
short day replace HALF_DAY; (4) single pool or 12 CL + 2 EL with proration;
(5) is `employment_periods` the single authority for joining/leaving dates.
