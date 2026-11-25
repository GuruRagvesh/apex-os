# A0 baseline for TechnoEdge

**PASS — source snapshot.** This record describes staging commit `bd9621a5a9975a94c419aba581a6612c595c97b5`, ten commits ahead of the design's `4f9679f8` with no commits unique to the older side. File lines refer to the pinned commit. The cron count, AI wiring and TechnoEdge text counts from the design still match. The newer staging removed the Insights switches.

**NOT CHECKED — running installation.** Saved settings and secrets, live job registration and execution, actual server timezone, deployment-side jobs, production routes and screenshots require runtime evidence. The results below are source checks.

## Scheduled work

**PASS — 31 declarations in 13 files.** Twenty-three declare `COMPANY_CRON_TIMEZONE` and eight omit a timezone. In the table, **Company** means the shared startup constant and **Host** means the cron library's server-clock default. The constant reads `COMPANY_TIMEZONE` and defaults to Asia/Kolkata. The 24-hour descriptions for Company rows assume that default. For Host rows, the India conversions assume a UTC server. The source describes that hosting setup. The live server clock is NOT CHECKED.

| Job and source | Schedule as declared | Timezone | What the handler does |
| --- | --- | --- | --- |
| Daily digest — `backend/src/modules/ai/ai.cron.service.ts:21` | `0 18 * * *` | Host | Reads tickets and leave, then logs counts. Email sending is disabled. A UTC host fires at 18:00 UTC / 23:30 IST. The intended India time needs owner confirmation. |
| Employee confirmation — `backend/src/modules/core/users/change-requests.service.ts:254` | `CronExpression.EVERY_HOUR` | Host | Checks pending employee confirmations hourly. Eligibility starts after 48 hours, with deduplication in 72-hour windows. |
| New-hire activation — `backend/src/modules/core/users/scheduled-user-activation.service.ts:23` | `*/5 * * * *` | Company | Activates scheduled hires due on the company date. |
| Transfer midnight — `backend/src/modules/core/users/transitions/transitions-scheduler.service.ts:36` | `30 0 0 * * *` | Company | Activates due transfers at 00:00:30, subject to the transfer capability. |
| Transfer sweep — `backend/src/modules/core/users/transitions/transitions-scheduler.service.ts:39` | `0 */15 * * * *` | Company | Rechecks due transfers every 15 minutes. |
| Separation midnight — `backend/src/modules/core/users/transitions/transitions-scheduler.service.ts:42` | `0 1 0 * * *` | Company | Processes due employment separations at 00:01, subject to the exit capability. |
| Separation reconcile — `backend/src/modules/core/users/transitions/transitions-scheduler.service.ts:45` | `0 */15 * * * *` | Company | Rechecks due separations every 15 minutes. |
| Full-and-final escalation — `backend/src/modules/core/users/transitions/transitions-scheduler.service.ts:48` | `0 20 9 * * *` | Company | Checks overdue settlement cases for escalation at 09:20. |
| Legal holds — `backend/src/modules/core/users/transitions/transitions-scheduler.service.ts:51` | `0 40 9 * * *` | Company | Checks due legal-hold reminders at 09:40. |
| User setup — `backend/src/modules/core/users/user-setup-issues.service.ts:255` | `0 9 * * *` | Company | Processes open user-setup issues for recurring reminders at 09:00. |
| Asset forms — `backend/src/modules/operations/assets/asset-form-reminder.scheduler.ts:17` | `0 10 * * 1-5` | Company | Sends eligible asset-form reminders at 10:00 Monday–Friday. |
| Leave reroute — `backend/src/modules/operations/leave/leave-scheduler.service.ts:17` | `*/15 * * * *` | Company | Checks pending requests whose approvers need rerouting. |
| Leave setup resettle — `backend/src/modules/operations/leave/leave-scheduler.service.ts:23` | `10 * * * *` | Company | Retries eligible requests waiting for leave setup, hourly at minute 10. |
| Emergency leave — `backend/src/modules/operations/leave/leave-scheduler.service.ts:29` | `0 10 * * *` | Company | Checks due emergency-leave follow-ups at 10:00. |
| Push delivery — `backend/src/modules/operations/notifications/push-notification.service.ts:147` | `* * * * *` | Host | Attempts pending or retryable notifications every minute when push is configured. |
| Unreported absence — `backend/src/modules/platform/attendance/absence/unreported-absence.service.ts:197` | `0 1 * * *` | Company | Checks employees for unreported absences at 01:00. |
| Policy settlement — `backend/src/modules/platform/attendance/policy/policy-lifecycle.scheduler.ts:22` | `5 0 * * *` | Company | Marks due scheduled policy versions active at 00:05. The same handler runs at startup. Effective dates already govern independently of settlement. |
| Attendance in-day — `backend/src/modules/platform/attendance/processing/attendance-scheduler.service.ts:54` | `20 10-20 * * *` | Company | Evaluates today's attendance in shadow or official mode, hourly at minute 20 from 10:20 to 20:20. |
| Attendance post-day — `backend/src/modules/platform/attendance/processing/attendance-scheduler.service.ts:75` | `30 0 * * *` | Company | At 00:30, evaluates the previous date in shadow or official mode. |
| Attendance corrections — `backend/src/modules/platform/attendance/processing/attendance-scheduler.service.ts:90` | `45 20 * * *` | Company | Checks at 20:45 and sends unresolved-day correction reminders on the last calendar day of the month. |
| Attendance finalization — `backend/src/modules/platform/attendance/processing/attendance-scheduler.service.ts:111` | `0 2 * * *` | Company | At 02:00, finalizes eligible previous-day records in official write mode. |
| Overdue alerts — `backend/src/modules/platform/automation/overdue-alerts.service.ts:107` | `*/15 * * * *` | Company | Checks execution and review SLAs and alerts eligible recipients. |
| Weekly overdue summary — `backend/src/modules/platform/automation/overdue-alerts.service.ts:149` | `0 9 * * 1-6` | Company | At 09:00 Monday–Saturday, sends a summary on the recipient's last working day of the week. |
| Meeting start and end — `backend/src/modules/platform/scheduler/scheduler.service.ts:84` | `* * * * *` | Host | Declared every minute with an empty handler. |
| Planned break — `backend/src/modules/platform/scheduler/scheduler.service.ts:124` | `* * * * *` | Host | Polls every minute for due planned-break warnings or end alarms. |
| Scheduled-ticket reminders — `backend/src/modules/platform/scheduler/scheduler.service.ts:213` | `0 * * * *` | Host | Checks one-time reminders with a one-hour lookback and recurring rules against company-local time. On a UTC host the hourly tick is :30 IST. The 09:00 and 18:00 company-hour rules therefore match at 09:30 and 18:30 IST. |
| Leave status — `backend/src/modules/platform/scheduler/scheduler.service.ts:304` | `1 0 * * *` | Company | At 00:01, sets approved leave users and their daily work sessions to on leave, then sets other users offline. |
| Midnight workday close — `backend/src/modules/platform/scheduler/scheduler.service.ts:354` | `*/15 * * * *` | Host | Polls stale sessions and workday policy stops. Reads the configured local cutoff and skips closure when a meeting prevents it. |
| Workday start — `backend/src/modules/platform/scheduler/scheduler.service.ts:460` | `*/15 9-11 * * 1-6` | Company | Sends deduplicated start reminders to eligible people who have yet to start. The active window is 09:30–11:00 Monday–Saturday. |
| Workday end — `backend/src/modules/platform/scheduler/scheduler.service.ts:488` | `*/15 18-20 * * 1-6` | Company | Sends deduplicated end reminders to people still active. The active window is 18:30–20:00 Monday–Saturday. |
| Inactive logout — `backend/src/modules/platform/scheduler/scheduler.service.ts:514` | `0 * * * *` | Host | Closes eligible sessions after two hours idle, using a local 09:00–20:00 hour guard. On a UTC host the eligible ticks run 09:30–20:30 IST. |

Counts by area are 9 people and lifecycle, 6 attendance and policy, 5 leave/assets/push, 10 shared scheduler and overdue alerts, and 1 AI digest.

## Company-owned settings

**PASS — 18 distinct shared keys with current source references.** The `AppSetting` table has one unique key per JSON value for the entire installation (`backend/prisma/schema.prisma:749`). These are fallbacks before any saved overrides. The values currently saved in a database are **NOT CHECKED**.

| Key | Code default and reader |
| --- | --- |
| `company` | Name TechnoEdge Learning Services, logo `/brand/technoedge-logo.png`, contact `hr@technoedgels.com`, website `https://www.technoedgels.com/`, country India, timezone Asia/Kolkata, currency INR, registered office Office No. B-2/201, Umang Premiere, G.No.677, 687(P), 6 Tal-Haveli, Dist-Pune, Wagholi-412207, Maharashtra, India, head office Baner Biz Bay, Office No. B-704, B-705 & B-706, 7th Floor, Laxman Nagar, Baner, Pune - 411045, Maharashtra, India, working days `Mon-Sat`. Full addresses are at `backend/src/modules/platform/settings/settings.service.ts:20–21`. The service overlays saved fields and refills blank profile strings. Settings Center reads the profile. The dashboard layout uses the accompanying appearance defaults. |
| `theme_defaults` | Theme `technoedge-light`, accent `royal-blue`. The service also accepts `john-wick-dark` and five other accents. Reads and validation are in `backend/src/modules/platform/settings/settings.service.ts:111–145`. |
| `workday_policy` | Asia/Kolkata, 540-minute minimum, employee 09:30–18:30 fixed, team lead entry 09:30–10:30 and exit 18:30–19:30 with a 540-minute minimum, manager flexible, auto-close on at 23:59. Workday services and the auto-close job read it. The settings route blocks direct edits. |
| `leave_policy` | Legacy annual quotas in days: employee 12, team lead 12, manager 15, intern 6. Working days `Mon–Sat`. Legacy leave uses these defaults and a built-in holiday list. The settings route blocks direct edits. |
| `sla` | Execution hours by priority, urgent 4, high 8, medium 24, low 72. Ticket timing, dashboards, analytics, reminders and Policy Center read it. |
| `review_sla` | Review hours by priority, urgent 2, high 4, medium 24, low 48. Same ticket-timing reader. Direct SLA edits through Settings are blocked. |
| `smtp` | Blank host, email and password, port `587`. The deprecated endpoint returns blanks and refuses changes. Resend uses `RESEND_API_KEY` and `RESEND_FROM_EMAIL` instead. See `backend/src/modules/platform/email/email.service.ts:50–56` and `backend/src/modules/platform/settings/settings.controller.ts:173–184`. |
| `attendance_v2` | Seven flags default false: `punchEvidenceEnabled`, `leaveAuthorityEnabled`, `leaveApprovalEnabled`, `regularizationEnabled`, `shadowEnabled`, `automaticEvaluationEnabled`, `officialWriteEnabled`. Attendance processing, punches, corrections and leave services read them. |
| `attendance_recovery` | Four flags default false: `ATTENDANCE_RECOVERY_ENABLED`, `ATTENDANCE_RECOVERY_R2_ENABLED`, `ATTENDANCE_RECONCILIATION_ENABLED`, `ATTENDANCE_AUTO_REPAIR_ENABLED`. Damage limits default to manual approval above 25 employee-days, hard stop above 5%, and whole-month loss hard stop on. See `backend/src/modules/platform/attendance/recovery/recovery-flags.ts:18–43` and `backend/src/modules/platform/attendance/recovery/damage-limits.ts:21–25`. |
| `attendance.payrollReportRecipient` | No recipient. Reads a valid To plus optional CC, or an older bare address. HR sets it. See `backend/src/modules/platform/attendance/reports/payroll-report.service.ts:45,520–553`. |
| `payroll.unresolvedAckRequired` | False. Gates acknowledgement of unresolved payroll items. See `backend/src/modules/platform/attendance/reports/payroll-report.service.ts:364`. |
| `assets.issuers` | Missing or empty list falls back to active HR accounts, excluding system accounts. Admins can save a list. See `backend/src/modules/operations/assets/asset-issuers.ts:9–35`. |
| `assets.ticketHandlers` | Missing or empty list gives no handlers. The first matching configured account receives new tickets. See `backend/src/modules/operations/assets/asset-mail.service.ts:9,34–44`. |
| `home_announcements_v1` | Empty array. Home reads active entries by audience and date. See `backend/src/modules/platform/dashboard/home-carousel.service.ts:10,39–47`. |
| `transitions.transferEnabled` | False. Enables department transfers when the required tables and columns are present. |
| `transitions.exitEnabled` | False. Enables exit and separation workflows when the required tables and columns are present. |
| `compliance.adminEnabled` | False. Enables compliance administration when the required tables and columns are present. |
| `compliance.retentionDefaultDeny` | False. Retention and proposal services check it. See `backend/src/modules/core/users/lifecycle/retention.ts:135–142` and `backend/src/modules/core/users/transitions/compliance/retention-proposals.service.ts:166`. |

Sources for the core defaults and edit rules are `backend/src/modules/platform/settings/settings.service.ts:11–59` and `backend/src/modules/platform/settings/settings.controller.ts:51–184`. Transition and compliance switches are defined in `backend/src/modules/core/users/transitions/capabilities.service.ts:16–28,66–80`. Ticket timing reads stored SLA maps at `backend/src/common/services/ticket-timing.service.ts:31–35,202–213`.

The old `insights` key has no current application reader at this pin. The dashboard switches were removed and server access now follows the reader's role (`backend/src/modules/platform/insights/insights-access.service.ts:6–20`). The `user-prefs-${userId}` records belong to individuals. Sales CRM's separate company-profile form stores values in the browser (`platforms/business/sales-crm/settings/frontend/lib/settings-store.ts:185,234–248,861–864`).

### Time, calendars and numbering

- `COMPANY_TIMEZONE` is read by the server's business-time service (`backend/src/common/services/tva.service.ts:45–46`) and independently by cron registration (`backend/src/common/constants/company-time.constants.ts:19`). Auth, user scheduling, Settings and Policy Center also read the deployment variable directly. Workday calculations can use the separate `workday_policy.timezone`. Browser helpers such as `frontend/lib/company-date.ts:10` still use Asia/Kolkata in code. Editing the profile timezone does not change those sources.
- `FINANCIAL_YEAR_START_MONTH` is read at `backend/src/common/services/tva.service.ts:142–174`. Valid months are 1–12, with April as the default. Leave balance and settlement, holidays, My Attendance, team Insights and Insights period helpers use the resulting year boundaries.
- Attendance and the newer leave path resolve employee assignments against dated shifts, weekly-off policies, holiday calendars and special working day or closure overrides. See `backend/src/modules/platform/attendance/context/daily-context.service.ts:53–79`, `backend/src/modules/platform/attendance/calendar/business-calendar.service.ts:85–108,256–306` and `backend/src/modules/operations/leave/leave-working-day.service.ts:123–169`. The company profile's working-days label serves the profile screen. Legacy leave uses its own setting.
- Numbering is coded separately. Tickets use a `TKT-` high-water mark, projects a count-based `PRJ-` code, quick templates `QTT-` and asset forms `AF-` with a date and random suffix. HR can enter a validated `OWN` employee code with four digits. Otherwise the database allocates a `TE-` number. See `backend/src/modules/operations/tickets/tickets.service.ts:1424–1457`, `backend/src/modules/operations/projects/projects.service.ts:134`, `backend/src/modules/operations/tickets/ticket-templates.service.ts:244`, `backend/src/modules/operations/assets/asset-forms.service.ts:144` and `backend/src/modules/core/users/users.service.ts:554–563`.

## AI module and claims

**PASS — one unconditional application module import, one digest declaration, four API handlers, two ticket interfaces, five other browser claim surfaces and one backend API documentation surface.** The pinned source still mounts the module and renders these controls and claims. Actual deployment credentials, API responses and live provider use are **NOT CHECKED**.

| Place | Pinned behavior |
| --- | --- |
| Backend load | `backend/src/app.module.ts:28,93` imports and mounts `AiModule` unconditionally. `backend/src/modules/ai/ai.module.ts:8–11` registers the controller, service and cron provider. |
| API | `backend/src/modules/ai/ai.controller.ts:11–47` exposes signed-in POST routes for priority, ticket summary, ticket-specific suggestions and manual digest. Summary and manual digest have additional role restrictions. Swagger labels the group AI Assistant. |
| Provider and writes | `backend/src/modules/ai/ai.service.ts:19–47,66–195` creates an OpenAI client for a nonblank `OPENAI_API_KEY`. With both provider keys absent it returns disabled or fallback responses. The checks also look for `ANTHROPIC_API_KEY` and this service has no Anthropic client. The model calls can send ticket text, comments, and summary input to OpenAI. The service reads tickets and computes responses without persisting results. The new-ticket browser can apply the suggested priority to a draft. Normal ticket creation persists it if the user submits the draft. |
| Digest | `backend/src/modules/ai/ai.cron.service.ts:21–90` registers the scheduled digest independently of provider credentials. The handler queries and logs, with email sending disabled. The manual digest returns disabled without provider keys. The branded HTML builder remains in the source at lines 143 and 229. |
| Browser API | `frontend/lib/api.ts:39–48` defines four client helpers. The priority and ticket-specific helpers have UI callers. |
| New ticket | `frontend/app/(dashboard)/(operations)/tickets/new/page.tsx:456–461,903–913` offers Suggest before checking provider state. The handler is enabled when the row is ready. A successful enabled response can show an AI toast. |
| Ticket details | `frontend/app/(dashboard)/(operations)/tickets/[id]/page.tsx:405–481,2455` always renders the suggestions panel. It requests data on expansion, then shows the disabled message if applicable. |
| Page metadata | `frontend/app/layout.tsx:9,11` claims AI-powered in the title and description. |
| Login and change password | `frontend/app/(auth)/login/page.tsx:98` and `frontend/app/(auth)/change-password/page.tsx:71` display an AI-powered tagline. |
| Welcome | `frontend/app/(auth)/welcome/page.tsx:85,99` calls Apex an AI-powered command centre and lists the assistant. |
| Public landing | `platforms/system/public-site/frontend/screens/ApexLandingPage.tsx:18,50,105,195–202,352–358` has AI navigation, claims in the hero and feature list, and a dedicated AI section. |
| API description | `backend/src/main.ts:58–68,78–80` uses AI wording in non-production Swagger and warns when the OpenAI key is absent. |

The five browser claim surfaces are page metadata, login, change password, welcome, and the public landing page. Swagger is an additional backend claim surface. The forgot-password page has TechnoEdge copy and no Apex AI claim. The Sales CRM lead service category, ticket department labels and Code of Conduct references describe business services, departments or policy. They are outside the Apex product claims above.

## TechnoEdge literals

**PASS — 188 text matches across 26 files in the four runtime trees, plus one named binary asset.** This is a case-insensitive count of the contiguous spelling in tracked `backend/src`, `frontend`, `platforms`, and `shared` text, excluding tests, docs, migrations, seeds and scripts. The design's wider repository search still yields 551 hits in 79 text files. Counts below include source examples and one source comment. The category applies to each file once.

| Category | Files / hits | Pinned evidence |
| --- | ---: | --- |
| Brand and copy | 15 / 33 | `backend/src/main.ts:62`; `backend/src/modules/core/auth/dto/login.dto.ts:5` (API example); `frontend/app/(auth)/change-password/page.tsx:71,205`; `frontend/app/(auth)/forgot-password/page.tsx:124`; `frontend/app/(auth)/login/page.tsx:98,113,154`; `frontend/app/(auth)/welcome/page.tsx:85`; `frontend/app/(dashboard)/layout.tsx:54`; `frontend/app/globals.css:158`; `frontend/app/layout.tsx:9,11,28,33`; `frontend/components/layout/topbar.tsx:171–178`; `platforms/core/users/administration/frontend/screens/UsersScreen.tsx:861` and `platforms/core/users/profiles/frontend/screens/UserProfileScreen.tsx:613,657` (examples); `platforms/system/public-site/frontend/screens/ApexLandingPage.tsx:455,459`; `shared/utilities/appearance-preferences.ts:3–7`; `shared/utilities/use-theme.ts:6,18,20,31,75`. |
| Email | 2 / 4 | `backend/src/modules/platform/email/email.service.ts:180,189`; `backend/src/modules/ai/ai.cron.service.ts:143,229` (retained digest template). |
| Legal and policy content | 3 / 126 | `backend/src/modules/platform/settings/code-of-conduct.content.ts` (116 matches); `platforms/system/public-site/frontend/screens/PrivacyScreen.tsx:13,23,35`; `platforms/system/public-site/frontend/screens/TermsScreen.tsx:13,19,23,27,31,35`. |
| Holiday data | 1 / 3 | `backend/src/modules/platform/attendance/calendar/official-holidays-2026.ts:2,17,30`. The import and seed path uses this dataset. Runtime holiday resolution reads stored calendars. |
| Settings defaults | 2 / 19 | `backend/src/modules/platform/settings/settings.service.ts:13–16,117,131,140`; `frontend/components/settings/SettingsCenter.tsx:703–706,764,1547,1555,1612–1613,1717,1838`. |
| Payroll and finance labels | 2 / 2 | `backend/src/modules/platform/attendance/reports/finance-handoff.ts:353`; `backend/src/modules/platform/attendance/reports/payroll-report.service.ts:273`. |
| Source comment | 1 / 1 | `backend/src/common/services/tva.service.ts:134`, explaining the April financial-year default. |
| Named logo asset | 1 binary | `frontend/public/brand/technoedge-logo.png`. |

### Parked for A1

| Area | Reason |
| --- | --- |
| Code of Conduct, privacy and terms | Preserve the applicable policy and legal wording until content can be assigned to the correct legal company. |
| Official 2026 holidays | Preserve the approved calendar source until holiday datasets are linked to companies. |
| Payroll and finance handoff | Preserve workbook labels and handoff behavior until export data is company-scoped. |
| Employee company label and example addresses | The profile company label will come from the employee's real company in A1. User administration, profile and API documentation example addresses sit outside the listed A0 brand surfaces. |
| Seeds, scripts, migrations and tests | The runtime literal table excludes these files. Company-specific provisioning, maintenance and test fixtures can be addressed when A1 introduces company records. Existing migration history stays intact. |

### A0 handoff notes

- The default logo asset and company text remain in shared public settings defaults. `technoedge-light` remains an accepted saved/API value. New output uses `light`.
- A blank sender-name setting preserves the existing Resend From value. A configured name changes only the display name. The address remains the verified address selected by the deployment.
- When this scheduler change is eventually released, use a single active scheduler. For the expected UTC host and Asia/Kolkata company timezone, switch after the old half-hour tick completes and before the new top-of-hour tick, away from midnight. This keeps the hourly reminder windows overlapping without a gap. The existing notification key suppresses repeated reminders in that window. Record the schedule and check delivery on each side of the release. **NOT CHECKED** in A0.

## Check record

| Check | Result |
| --- | --- |
| Pinned staging ancestry and comparison to the design commit | PASS |
| Cron source declarations, file/line anchors, schedules and timezones | PASS |
| Shared setting keys, source defaults and deployment variable readers | PASS |
| AI module import, endpoints, visible copy and dormant or active source paths | PASS |
| Runtime literal scan and parked A1 areas | PASS |
| Running services, database connectivity and values, deployment secrets and cron registration | NOT CHECKED |
| UI screenshots, builds and tests | NOT CHECKED in this read-only baseline |
