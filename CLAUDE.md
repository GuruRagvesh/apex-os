# CLAUDE.md

## Colours follow the theme

Owner's rule, 29 Dec 2026, for every feature: green in the Green theme, blue in the Blue theme.

- Use the theme variables (`var(--accent)`, `var(--accent-text)`, `var(--accent-subtle)`, `var(--border-primary)`...). Never write a fixed blue or green for buttons, links, highlights or animations.
- [DESIGN.md](DESIGN.md) gives the Blue values and [DESIGN-GREEN.md](DESIGN-GREEN.md) the Green ones. Where DESIGN.md says "blue", read "the theme's colour". Sizes, spacing and layout are the same in both.
- A page turns green only inside `.apex-green-section`; add it to a new page.
- Red buttons and the status, priority and chart colours stay the same in both themes.
- Look at new work in both themes, starting with the one the local app is set to (Green is the default).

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
