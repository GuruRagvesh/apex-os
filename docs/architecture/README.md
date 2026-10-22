# Architecture Documentation

How Apex OS is put together, and why.

## Start here

A read-only audit of the whole system, from source, dated 2026-09-30. These three
describe Apex OS **as implemented**; the canonical documents below describe how it
is meant to be structured and where it is going.

| Document | What it answers | Audience |
| --- | --- | --- |
| [`APEX_OS_ARCHITECTURE_EXECUTIVE_SUMMARY.md`](APEX_OS_ARCHITECTURE_EXECUTIVE_SUMMARY.md) | **Why the system is shaped this way, and what needs deciding** — the five defining architectural decisions, what is genuinely strong, the ten issues that matter to a decision-maker, thirteen recommendations, and what the audit could not establish. | leadership |
| [`APEX_OS_COMPLETE_ARCHITECTURE.md`](APEX_OS_COMPLETE_ARCHITECTURE.md) | **How every part actually works** — 36 sections: module map, database, auth, authorization, attendance, tickets, workday, leave, comp off, policy, analytics, events, files, backup, deployment, cron, integrations, sequence diagrams, the source-of-truth matrix, 22 business invariants, the risk register, and a glossary. | engineers |
| [`APEX_OS_ARCHITECTURE_INVENTORY.json`](APEX_OS_ARCHITECTURE_INVENTORY.json) | **The same facts, machine-readable** — scale counts, modules with maturity, cron jobs with timezone status, integrations, source-of-truth entries, invariants, the risk register, and every recorded unknown. | tooling |

Three conventions those documents follow, worth knowing before reading them:

- **Source code is authoritative.** Where documentation disagreed with the
  implementation, the disagreement is recorded, not reconciled. The recorded
  disagreements are listed in the inventory under `documentationDisagreements`.
- **Anything unprovable from the repository says so.** "UNKNOWN / NOT PROVABLE
  FROM REPOSITORY" is used literally, and the executive summary ends with the
  full list.
- **Audit depth is uneven and marked.** Attendance, leave, comp off, workday, the
  analytics surfaces, the authorization layer and Sales CRM were read closely.
  The AI module, comments and task types were enumerated structurally only.

## Canonical documents

Read in this order to understand the architecture:

| Document | What it answers |
| --- | --- |
| [`REPOSITORY_MAP.md`](REPOSITORY_MAP.md) | What the repository looks like **today** — every top-level directory, the backend and frontend structures, where Prisma and tests live, which executables still need a safety audit, and why runtime code was not moved during documentation compartmentalization. |
| [`MODULAR_ARCHITECTURE_FOUNDATION.md`](MODULAR_ARCHITECTURE_FOUNDATION.md) | What we are building **toward** and why — platform responsibilities, dependency direction, the key placement decisions (`shared/time`, `database/client`, `apps/e2e`, `public-site`, scheduler ownership), migration phases, Phase 0 scope and non-goals, rollback. |
| [`VERTICAL_SLICE_MIGRATION_MAP.md`](VERTICAL_SLICE_MIGRATION_MAP.md) | **Where each file goes** — a target location for all 500 tracked runtime files, the thirteen applied architecture decisions, and the four questions deferred to later phases. |
| [`COMPONENT_TEMPLATE.md`](COMPONENT_TEMPLATE.md) | **What a component looks like** — the internal shape every vertical slice takes, the public entry point, and why folders are created only when real files exist. |
| [`PUBLIC_API_CONVENTIONS.md`](PUBLIC_API_CONVENTIONS.md) | **What may import what** — the sixteen import rules, with allowed and forbidden examples, and which of them the validator enforces automatically. |

## Enforcement

Boundary rules are machine-checked:

```bash
npm run architecture:test    # validator self-tests
npm run architecture:check   # scan the repository
```

Configuration lives in `architecture-boundaries.json`; the validator is
`scripts/architecture/validate-boundaries.mjs` (Node built-ins only, no
dependencies). CI runs both on pull requests and on pushes to `main` and
`staging`.

Scope note: enforcement currently covers `apps/`, `platforms/`, `database/`
and `shared/`. The live roots `frontend/`, `backend/` and `e2e/` are excluded
until their modules migrate.

## Also here

- [`system/`](system/) — service-level and cross-cutting system design.
- [`data/`](data/) — data model, schema-level design, time/date authority.
- [`decisions/`](decisions/) — recorded architecture decisions, one per file.

All three directories exist and are **currently empty** (verified 2026-09-30).
Until they hold something, service-level design lives in
[`APEX_OS_COMPLETE_ARCHITECTURE.md`](APEX_OS_COMPLETE_ARCHITECTURE.md) §§4–22 and
the data model in its §6.

## Does not belong here

- Per-feature documentation → [`../features/`](../features/)
- Historical program implementation reports → [`../programs/`](../programs/)
- Operational runbooks → [`../operations/`](../operations/)

## Standing policy

New feature development should prefer modular feature locations. Existing stable
runtime code moves only when actively modified, tested and reviewed — see
[`REPOSITORY_MAP.md`](REPOSITORY_MAP.md) for the full rationale.
