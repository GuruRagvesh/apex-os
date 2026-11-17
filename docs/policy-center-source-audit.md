# Policy Center source audit and handoff

Updated: 17 November 2026. This file is internal implementation documentation. The employee interface does not show source filenames or source IDs.

## Decision order

1. A direct user decision made after the documents takes precedence for the affected topic.
2. **Code of Conduct.pdf** is the primary conduct policy. Related conduct topics lead to its single canonical policy and acknowledgement.
3. **Policies_Refined (3).docx** supplies the remaining company-policy clauses. Its 60 numbered clauses are preserved in `refined-policy-clauses.ts` and mapped to the 37 Policy Center entries below. The additional entry separates a readable public-review rule from the POSH procedure that remains on hold.
4. **Apex_OS_Policy_Center_Blueprint.docx** supplies the six-section navigation plan. It is a design plan, not a second employee policy source. Where it says HR cannot edit master policies, the later direct user instruction permitting HR, Admin and Super Admin to edit company policies takes precedence.

Source file SHA-256 values:

- `Policies_Refined (3).docx`: `274525E645A233D886380513BB1C60835E202C1B87E3D394B043BBCED1610041`
- `Apex_OS_Policy_Center_Blueprint.docx`: `3FA785D2C5B8332461AC1B239C35EBA3203C945EB633053E8CF041950D44F8C6`
- `Code of Conduct.pdf`: `5DBD1FA288C1D77EA3F2866A619C4A7D878A5D02B3A60B0AD9A5FE997C2B1DD2`

## Coverage and publication

- The catalog maps all 60 refined-policy clause IDs exactly once to 37 entries across six sections. A unit test enforces the mapping and checks that each published non-conduct entry contains its complete mapped clause text. A normalized text comparison against the supplied DOCX matched all 60 clause titles and bodies; formatting differences such as line breaks are ignored.
- The employee library has 31 publishable company policies, one POSH entry on hold, and five conduct references that point to the primary Code of Conduct. The references are not duplicate policies or separate acknowledgement requests.
- The Code of Conduct has 11 document sections. It remains the complete primary conduct text. The POSH item stays on hold until the company supplies and authorizes the specific legal procedure.
- The refined source includes a one-third-pay-deduction statement and a future permanent-deletion note. The library preserves the source text, while operational enforcement remains separate. Publication here does not activate payroll deductions or a deletion workflow.
- Leave uses a single annual paid balance for new requests. Historical Casual/Sick fields remain in stored policy versions for old records; they are not editable as current entitlements.
- No supplied-document filename, provenance label, or source ID is returned by the employee policy API.

## Direct decisions compared with the documents

| Topic | Supplied-document position | Later user direction and implemented treatment |
| --- | --- | --- |
| Conduct | The refined policy clauses and the separate Code of Conduct both cover conduct. | The Code of Conduct is the primary, complete employee policy. Overlapping refined entries are references to it, without duplicate acknowledgement requests. |
| Source attribution | The documents have filenames, clause numbers, and provenance. | The employee policy page does not show source-document names or IDs. This audit keeps the mapping internally for review. |
| Editing authority | The blueprint limits editing of master policies more narrowly. | HR, Admin, and Super Admin can draft and publish company policies; only Super Admin can edit and publish system policies. |
| Leave entitlement | The supplied clauses describe leave and the database retains historical Casual/Sick fields. | Current new paid-leave requests use one annual paid balance. Historical Casual/Sick fields remain for existing records, without being presented as editable current entitlements. |
| POSH procedure | Refined clause 5.7 calls for a company-approved procedure. | The detailed procedure remains on hold. Clause 5.6 on public reviews is published separately so holding POSH does not hide that guidance. |
| Payroll deductions and deletion | The refined text includes a one-third-pay-deduction statement and a future permanent-deletion note. | The full supplied text remains readable, but those statements do not themselves configure payroll or data-deletion automation. |
| Ticket classification | The application previously allowed direct type and subtype changes. | Classification is a system-policy draft followed by an atomic Super Admin publication; the old direct mutation endpoints reject writes. |

These are product and publication decisions, not edits to the supplied files. A newly approved company policy revision, if published later, supersedes its baseline for employees while retaining version history and acknowledgement against the exact published version.

## Clause map

| Library entry | Employee title | Refined clause IDs | State |
| --- | --- | --- | --- |
| 01.01 | Joining, identity & probation | 1.1, 1.2, 1.3 | PUBLISHED |
| 01.02 | Roles, departments & transfers | 1.4, 1.5 | PUBLISHED |
| 01.03 | Deactivation & reactivation | 1.6 | PUBLISHED |
| 01.04 | Records & corrections | 9.1, 9.2 | PUBLISHED |
| 01.05 | Policy acknowledgement | 9.3 | PUBLISHED |
| 01.06 | Archives, retention & legal holds | 9.4, 9.5, 9.6, 9.7 | PUBLISHED |
| 02.01 | Working calendar & shifts | 2.1, 2.2, 2.3 | PUBLISHED |
| 02.02 | Attendance classification & late arrivals | 2.4, 2.7 | PUBLISHED |
| 02.03 | Punch, photo, location & device evidence | 2.5, 2.6 | PUBLISHED |
| 02.04 | Attendance corrections | 2.8 | PUBLISHED |
| 02.05 | Leave allocation, usage & holidays | 3.1 | PUBLISHED |
| 02.06 | Comp Off | 3.2 | PUBLISHED |
| 02.07 | Absence & unpaid leave | 3.3 | PUBLISHED |
| 03.01 | Work & ticket categories | 4.1, 4.2 | PUBLISHED |
| 03.02 | Assignment & approval | 4.3, 4.4 | PUBLISHED |
| 03.03 | Ticket lifecycle | 4.5 | PUBLISHED |
| 03.04 | Service levels, escalation & review | 4.6 | PUBLISHED |
| 03.05 | Quality & performance review | 4.7 | PUBLISHED |
| 04.01 | Code of Conduct | 5.1, 5.2 | PUBLISHED |
| 04.02 | Conflicts & gifts | 5.3 | REFERENCE → policy-04-01 |
| 04.03 | Grievance & discipline | 5.4, 5.5 | REFERENCE → policy-04-01 |
| 04.04 | Respectful workplace & POSH | 5.7 | HOLD |
| 04.05 | NDA, intellectual property & access | 6.1, 6.2, 6.3 | REFERENCE → policy-04-01 |
| 04.06 | Internet, email, USB & device security | 6.4, 6.5, 6.6 | REFERENCE → policy-04-01 |
| 04.07 | Security incident management | 6.7 | REFERENCE → policy-04-01 |
| 04.08 | Public reviews & manual reporting | 5.6 | PUBLISHED |
| 05.01 | Assets & ID | 7.1 | PUBLISHED |
| 05.02 | Asset use, return & clearance | 7.2, 7.3 | PUBLISHED |
| 05.03 | Business travel | 7.4 | PUBLISHED |
| 05.04 | Expense reimbursement | 7.5 | PUBLISHED |
| 05.05 | Recovery & system boundaries | 7.6, 7.7 | PUBLISHED |
| 06.01 | Payroll attendance inputs | 8.1 | PUBLISHED |
| 06.02 | Payroll-month administration | 8.2 | PUBLISHED |
| 06.03 | Notice & release | 8.3, 8.4 | PUBLISHED |
| 06.04 | Resignation & withdrawal | 8.5 | PUBLISHED |
| 06.05 | Final settlement & holds | 8.6, 8.7 | PUBLISHED |
| 06.06 | Payroll & settlement adjustments | 8.8 | PUBLISHED |

## Permissions and change flow

| Actor | Read company policies | Edit/publish company policies | Edit/publish system policies |
| --- | --- | --- | --- |
| Employee, Intern, Team Lead, Manager | Yes | No | No |
| Assigned HR user | Yes | Yes | No |
| Admin | Yes | Yes | No |
| Super Admin | Yes | Yes | Yes |

- Company edits create a draft, then a published revision with an effective date. Employees acknowledge the exact published version. Custom company policies can be archived; supplied catalog policies cannot be archived through this flow.
- System work schedule and service levels use effective-dated revisions. Governed leave versions use the separate two-person approval lifecycle. Ticket classification uses a draft and an atomic publish-for-today transaction because tickets reference live type and subtype IDs. Referenced classifications cannot be deleted.
- The old direct ticket-type write endpoints reject mutations and point administrators to System policies.

## Local verification

- Backend and frontend production builds passed. Focused policy and settings unit tests passed (40 tests across six suites).
- The latest six-suite regression rerun passed all 40 tests. The rebuilt local API returned 31 published policies, exposed the full public-review clause as `PUBLISHED`, kept the POSH item at `HOLD`, and returned no source IDs in the employee response.
- Against the fresh local scratch database, a Super Admin saved, published and removed global and department-specific ticket classifications. The department-specific choice appeared only in that department; the old direct write endpoint returned HTTP 409.
- Employee, Admin, HR and Super Admin API permissions matched the matrix above. HR was enabled temporarily on one scratch employee and restored.
- An HR user drafted a custom company policy, Admin published it, one employee acknowledged it, another employee remained unacknowledged, and Admin archived it. A bug in the controller's user ID forwarding was fixed during this check.
- A temporary local leave-policy series completed draft → approval → scheduled activation with two Super Admin users. The maker's own activation attempt was rejected. Both temporary versions were removed after confirming no employee profile referenced them.
- Repeating an acknowledgement kept its original acknowledgement timestamp and advanced only the viewed timestamp. The temporary local acknowledgement was removed after the check.
- Browser visual inspection was not performed because the user requested no browser control. The local API test does not establish that the UI is visually correct.

## Rollout notes

- The supplied files live outside the repository. This audit fixes their identity by hash, but an independent legal/content approval is still needed before treating text changes as an enforceable employment or payroll rule.
- Existing staging data and deployment have not been changed by these local checks.
