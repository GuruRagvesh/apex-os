# Apex OS — Architecture Executive Summary

**Audience:** company leadership and anyone deciding what Apex OS should become next.
**Date:** 2026-09-30 · **Repository state:** branch `feature/attendance-settings-control-center`, HEAD `cf35fc6`, `origin/main` `d2829d7`
**Method:** read-only audit of the source code. Where the code and the documentation disagreed, the code won and the disagreement is recorded.

---

## 1. What Apex OS is

Apex OS is TechnoEdge's internal operating system. Roughly 56 employees use it every working day to start their day, take breaks, execute assigned work, record attendance, request leave, and end their day. HR uses it to correct attendance, close months, and hand payroll-relevant figures to Finance. Managers use it to see their teams.

It is a single-company system, not a product with tenants. That is a deliberate simplification and it is visible throughout: one user table, one department tree, one set of policies.

Four business systems share that foundation:

| System | What it decides | Maturity |
|---|---|---|
| **Ticket execution** | who does what work, how long it took, whether it met its deadline | in production, mature |
| **Workday** | when a person's day started, when they were on break, when it ended | in production, mature but fragile |
| **Attendance & HRMS** | what a day officially was; leave; comp off; month close; payroll figures | in production; a major upgrade is built and not yet released |
| **Sales CRM** | leads | leads works; two more screens are badged "Launching Soon"; four render with no data source |

The measured size: 46 backend modules, 41 API controllers, 69 services, 58 database tables, 50 migrations, 48 frontend routes, 145 backend test suites.

---

## 2. The five architectural decisions that define the system

Everything else follows from these.

**1. Evidence is separated from interpretation, permanently.**
When somebody punches in, a row is written to the punch-evidence table and that row is never edited again. If HR later decides the arrival was really 09:30, that decision is a *separate* record. The original stays. This means the question "what actually happened, and who changed how we read it?" always has an answer — and it means no correction can quietly erase a fact.

**2. The login token carries no authority.**
The session token contains only a user id and an email address. No role, no department, no permissions. The server re-reads who you are and what you may do on **every single request**. The cost is one database read per request. The benefits are two: a deactivated employee loses access on their next click rather than whenever their token expires, and there is no permission claim in the token for anyone to forge — because there are none.

**3. Policy is versioned and resolved by date, never by "current".**
Attendance policy, shift policy, leave policy, holiday calendars and weekly-off rules all move through DRAFT → APPROVED → ACTIVE → SUPERSEDED, each version stamped with the dates it governs. When the system explains a day in March, it uses the policy that was active in March. A policy change tomorrow does not retroactively rewrite what last quarter was.

**4. Authority is centralised, not re-derived.**
Ten services in one folder own every cross-cutting decision: who may see a user, who may approve a leave request, who may transition a ticket, what the company's time is, and — importantly — one service is the *only* code permitted to write a work session. Domains ask; they do not re-implement. This is why a permission fix lands in one place instead of eleven.

**5. New behaviour ships dark.**
The attendance upgrade has three switches, all defaulting to off. It can run in shadow mode, computing real results that are deliberately never saved, so its answers can be compared against the live system before anything depends on them. Enabling shadow and official mode at the same time is refused as a configuration error rather than resolved by picking one — because a system whose behaviour differs from its administrator's belief is worse than a system that stops.

---

## 3. What is genuinely strong

**Attendance correctness is unusually well defended.** The system holds three different notions of time — how long somebody was present, how long their work session ran, and how much productive time they logged against tickets — and never substitutes one for another. The rule that a lunch break does not shorten your recorded presence is implemented independently in three modules, and each one is tested by deliberately introducing the opposite behaviour and requiring the test suite to fail.

**A missing record is never read as absence.** If the system has not yet evaluated a day, it reports "not evaluated". It does not report the employee as absent. "We haven't looked" and "they didn't come in" are different facts, and conflating them in a payroll-adjacent system is how people get docked pay for a data gap.

**Consequence arithmetic uses whole sixths of a day, not decimals.** One day is six units. A third of a day is two units. This avoids the entire class of defect where 0.333 + 0.333 + 0.333 fails to equal 1 and an employee is short a fraction of a day nobody can explain.

**Backup and restore guards fail closed in opposite directions.** Backing up must prove the target *is* production; restoring must prove it is *not*. An unrecognised database is refused rather than assumed safe.

**Month close cannot be triggered automatically.** There is no scheduler for it. Sending attendance figures to Finance is always a human act, because an automatic dispatch would eventually email unreviewed data as though it were settled.

**Production repair tooling requires effort to be dangerous.** Repair scripts default to a dry run, require an explicit flag, require a typed confirmation phrase, require environment markers proving the target, and operate on an explicit list of records rather than discovering targets themselves.

---

## 4. What needs attention

Twenty-one issues were catalogued; six are High severity, and one previously believed release-blocking was resolved during the audit. These are the ones that matter to a decision-maker.

### Release-blocking (1)

**A. Three database migrations are written and applied nowhere.** The comp-off workflow, the workday reminder upgrade, and the new attendance policy ladder each need a schema change that has not been applied to any database. The code that needs those columns is built and tested. Until the migrations run, those features cannot work, and the schema and code must deploy together — they cannot be split across two releases.

### Resolved during this audit — previously believed release-blocking

**B. Migrations no longer run on deploy, and this is now provable.** Until August, starting the application applied database migrations, which meant every deploy, restart and automatic health recovery was an unannounced schema change against live data. That was removed. The open worry was that the hosting dashboard overrides the repository's setting, and a dashboard check last August confirmed it does — the services run a script from the code rather than the repository's deployment file.

So the real question was what that script contains, and the answer is checkable: **every start command the repository can name now runs the application and nothing else**, including on the `main` branch that production builds from. The narrow residual unknown is whether someone has edited the dashboard field since August. This is no longer a release blocker; it is a thing to glance at.

### Operational risk (3)

**C. Six of eleven scheduled jobs run on the wrong clock.** Five of the background jobs declare the company timezone; the other six do not, and therefore run on the server clock, which is UTC. Two of those six are the jobs that close abandoned work sessions. The consequence is that a session may be closed against the wrong calendar day, which affects an attendance record.

**D. No automated backup is defined anywhere in the repository.** The tooling to take a backup, verify it, and restore it all exists and is well built. What does not exist in the code is anything that runs it on a schedule. How production backups are currently triggered could not be established.

**E. A restore has never been executed against a real backup.** The verification path is written and tested; it has not been run end to end. Until it has, the backup is an untested backup.

### Correctness (2)

**F. One attendance screen re-computes history live.** Most attendance surfaces read the stored official record. One endpoint recalculates every day on request — so if policy changed since a month was closed, that screen can display something different from what was actually finalised and sent to Finance. The screens that feed payroll, the console, the employee dashboard and analytics all read stored records, so this is a display inconsistency rather than a payroll error. It should still be fixed.

**G. One report column applies the wrong shift to everyone.** The monthly register's "late arrivals" column uses a single hardcoded 10:30 cutoff — the Team Leader shift — for all employees. For an employee whose shift starts at 09:30, a 10:00 arrival is late to the attendance engine and on time in that column. The two disagree on the same day.

### Security posture (2)

**H. Ticket notifications are broadcast to everyone connected.** Two realtime events are sent to every open browser session rather than to the people entitled to see them. Other events in the same file are correctly targeted, so this is an inconsistency rather than a design gap — and it means ticket information can reach a screen whose owner could not open that ticket through the API.

**I. Two endpoints accept unvalidated input.** The system validates and filters request bodies globally — but that protection is skipped for any endpoint whose body is declared without a type. This is not theoretical: it is exactly how a leave-request vulnerability existed that allowed a submitter to set fields they had no authority over. That specific defect has been fixed and is on the main branch. Two other endpoints still use the pattern that caused it.

### Worth knowing, not urgent (1)

**J. The Sales CRM navigation is wider than the Sales CRM.** Eight screens are
reachable; one of them is backed by a working API. Two are honest about it and
carry a "Launching Soon" badge. The other four — dashboard, analytics, database
and settings — render without a badge and without calling any endpoint at all.
Anyone judging Sales CRM by its menu will overestimate it substantially. This is
a decision to make, not a bug to fix: either finish those screens or mark them
the way the other two are marked.

---

## 5. The unusual thing about how this system is tested

There are 145 backend test suites and **no frontend test framework at all**. Frontend behaviour is guarded instead by static analysis scripts and by backend tests that read frontend source files as text. This is unconventional and worth a deliberate decision rather than continued drift.

More significant is a practice rather than a tool. Throughout this work, tests were verified by deliberately breaking the code they guard and requiring them to fail. That exercise repeatedly found tests that passed *for the wrong reason* — a check whose pattern could never match anything, a check that accepted a disabled database constraint because it only looked for a name as a substring, test data whose values happened to collide so that swapping two fields was invisible. Roughly a hundred such deliberate defects were introduced and killed in this phase alone.

The lesson generalises, and it is the one worth carrying to the rest of the codebase: **a passing test is evidence only if it has been shown to fail.** Test count is not correctness. Three suites are currently failing on the main branch.

---

## 6. Where Apex OS stands today

The system is in daily production use and works. Tickets, workday, leave, attendance evaluation, notifications and the console are all mature.

One major piece of work is finished and waiting. The attendance upgrade — a rebuilt evaluation engine, an employee dashboard, company analytics, a versioned policy ladder, and audit tooling to compare the new engine against the live one on real data — is built, tested, and assembled into a release candidate. It has never been run against real production data. That is the next step, and it is deliberately sequenced: restore a verified backup to a safe database, run the new engine in shadow mode against it, compare every result against what the live system recorded, and only then decide whether to release.

One thing must happen before that release: apply the three pending migrations in a controlled step, together with the code that needs them.

---

## 7. Recommendations

**Before the next release**
1. Apply the three pending migrations as one explicit, human-run release step with the code that needs them. This is the one remaining release blocker.
2. Complete the restore rehearsal. An unrehearsed restore is a plan, not a capability.
3. Glance at the hosting dashboard's start command to confirm nobody has edited it since August. Every command the repository can name is clean, so this is a confirmation rather than an investigation.

**Within the next quarter**
4. Give the six untimezoned scheduled jobs the company timezone. Two of them mutate work sessions.
5. Define automated backups somewhere in the repository, so the schedule is reviewable rather than assumed.
6. Scope the two remaining realtime broadcasts to the people entitled to see them.
7. Give the two untyped endpoints real request types, restoring global validation to them.
8. Make the monthly register's late-arrival column use each employee's own shift.
9. Badge the four unbacked Sales CRM screens the way deals and requirements sourcing are already badged, or finish them. Four unmarked empty screens is a worse state than two marked ones.

**Structural, on a longer horizon**
10. Decide what the frontend's test story is. The current answer is "static analysis and backend tests reading source as text", which is a real strategy but should be a chosen one.
11. Bring the frontend inside the architecture validator's enforced scope, or state explicitly that it stays outside.
12. Decide whether the vertical-slice migration continues. Attendance is deliberately frozen in the legacy layout, and the backend cannot use the slice layers at all because of where it is deployed from. Two architectures coexisting indefinitely is a choice; it should be made rather than inherited.
13. Either make staging genuinely operational or retire the idea. Right now the hosting configuration defines one service, while scripts and guards reference a staging environment — so "test it on staging first" is a rule the infrastructure cannot currently keep.

---

## 8. What this audit could not establish

Stated plainly, because a gap presented as a finding is worse than a gap named.

- Whether the hosting dashboard's start command has been edited since August 2026. It does override the repository's deployment file, but every command the repository can name is clean, so the exposure is narrow.
- How production database backups are actually triggered
- Whether staging exists in a usable form
- Whether the Sentry integration does anything (the configuration is read; no monitoring library was found using it)
- Which Node.js version the system is meant to run on (no version is declared anywhere)
- The depth of the AI module, comments and task types — these were mapped structurally but not read line by line, and statements about them in the full document are correspondingly thinner

The complete audit, with file-level evidence for every claim above, is in [APEX_OS_COMPLETE_ARCHITECTURE.md](APEX_OS_COMPLETE_ARCHITECTURE.md). The machine-readable inventory is in [APEX_OS_ARCHITECTURE_INVENTORY.json](APEX_OS_ARCHITECTURE_INVENTORY.json).
