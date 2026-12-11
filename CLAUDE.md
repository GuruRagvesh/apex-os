# CLAUDE.md

## Reuse first

Before writing a new component, hook, helper, service or script, look it up in the catalogue: [docs/reuse/CATALOGUE.md](docs/reuse/CATALOGUE.md). Start with its index by need, and check [docs/reuse/DUPLICATES-AND-GAPS.md](docs/reuse/DUPLICATES-AND-GAPS.md) for which copy to use.

Each entry has one reuse level:

- **IMPORT**: import it. Do not copy it.
- **COPY**: copy it, then record the copy (copy path, original path) in DUPLICATES-AND-GAPS.md.
- **RETIRED**: read it and copy from it only. Never import it.
- **DO NOT USE**: use the part the entry names instead.

Every pull request that adds, moves or removes a reusable part updates `docs/reuse/catalogue.json` (and CATALOGUE.md when the part has a full entry), then runs:

```bash
node scripts/reuse-catalogue.mjs --check
```

It must exit 0. NEW means a reused export is not in the catalogue: add an entry, or run `node scripts/reuse-catalogue.mjs --sync-known` to list it as not yet catalogued. MOVED and REMOVED mean an entry's path or exports are out of date. STALE is a warning to re-check an entry and update its `lastVerifiedCommit`.
