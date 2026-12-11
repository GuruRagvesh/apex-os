# HR Management: pixel table (run 3, 11 Dec 2026)

Every screen against its HTML design at the five build widths. **Target:** under 2% at 1680/1280/1024/820 and under 5% at 390. "Before" is staging at 9113a5b9; "after" is staging at dd9c8dac.

## How it was measured
- **Pages:** each screen's dev fixture route (`/dev/hr-assets-fixture`, `/dev/my-assets-fixture`, `/dev/hr-people-fixture`, `/dev/hr-attendance-fixture`, `/dev/wp-fixture/tickets`). They need no backend and carry the design's sample figures with made-up names.
- **Designs:** `docs/design/` (hr-assets, my-assets-employee, hr-people, hr-attendance, work-productivity/wp-tickets).
- **Tickets:** `scripts/frontend/pixel-diff.mjs`, crop 216 px at 1680/1280 and 64 px at 1024/820, and `--design-hide=.sb --frame-dir=frontend/public` at 390. The % is over a 5000 px frame.
- **Assets and My assets:** section by section (hero, KPIs, each titled card, dialogs), each block at its own position with a ±1 px vertical search, strict %. The design's sample names are swapped for the fixture's made-up names before capture.
- **People and Attendance:** the same pixel rule and crops as Tickets, clicking each Attendance view in both pages. "Frame %" follows the Tickets convention.
- Device scale 1, reduced motion.

## Results (strict %, before → after)

| Screen | 1680 | 1280 | 1024 | 820 | 390 | Status |
|---|---|---|---|---|---|---|
| Assets · Analytics | 17.7 → 15.7 | 21.7 → 19.0 | 23.5 → 21.8 | 26.0 → 23.2 | 25.0 → 23.4 | Approved exceptions |
| Assets · Register, by person | 20.3 → 17.8 | 21.5 → 11.2 | 21.7 → 11.3 | 25.2 → 13.1 | 22.9 → 12.0 | Approved exception (owner, 11 Dec) |
| Assets · Register, by asset | 20.3 → 19.1 | 21.7 → 19.1 | 21.6 → 19.0 | 24.3 → 19.6 | 21.0 → 18.2 | Approved exceptions |
| Assets · Requests | 7.2 → 5.5 | 9.2 → 6.4 | 9.8 → 6.8 | 14.2 → 8.3 | 9.8 → 5.2 | Approved exception (owner, 11 Dec) |
| Assets · Add dialog | 6.4 → 6.4 | 6.4 → 6.4 | 6.4 → 6.4 | 6.4 → 6.4 | 23.6 → 11.8 | Approved: owner keeps every field |
| My assets · Raise, steps 1–3 | 0.11–0.19 | 0.11–0.16 | 0.12–0.17 | 0.13–0.19 | 0–0.1 | Within target |
| My assets · Raise, step 4 | 5.00 | 5.20 | 5.33 | 5.71 | 6.97 | Approved: signing needs a schema change |
| My assets · My items | 0.11 | 0.12 | 0.12 | 0.13 | 0.03 | Within target |
| My assets · My requests | 0.18 | 0.20 | 0.21 | 0.23 | 0 | Within target |
| People | 2.62 | 6.54 | 4.04 | 4.53 | 19.26 | Approved differences (data; design defect at 390) |
| Attendance · Analytics | 13.83 | 16.77 | 23.77 | 26.67 | 32.2 | Approved: design file out of date |
| Attendance · Daily | 11.32 | 15.06 | 16.04 | 19.62 | 26.27 | Approved: design file out of date |
| Attendance · Requests | 7.11 | 7.80 | 7.54 | 11.37 | 24.48 | Approved; sideways scroll at 390 fixed (#349) |
| Attendance · Monthly | 7.54 | 10.14 | 11.33 | 16.23 | 25.51 | Approved: design file out of date |
| Work and Productivity · Tickets | 5.12 → 0.27 | 7.49 → 0.33 | 12.13 → 0.39 | 14.95 → 0.50 | 17.17 → 0.88 | Within target (#346) |
| My Team | no number | no number | no number | no number | no number | No pixel target (owner): audit only |

Screens with a single number were re-measured on current code with no change in this run.

## Approved differences, per screen

The owner approved each of these on 11 Dec 2026. The screenshots for each are in the run-3 report to the owner, not in this public repository.

**Assets (all screens)**
- The view row has six cards (Asset summary and Import sheet added), not four, so the cards are narrower and their text wraps. Content we keep.
- The health rate line ("N working or spare · N not working") is longer than the design's and wraps at 1280–820. Content we keep.
- Damaged and Missing are amber, not red (owner decision, #326). The laptop-tier card was removed by the owner.

**Assets · Analytics**
- One item's story: the design has an item picker and a timeline in the card; ours links to the register. Later list (feature).
- Asset allocation by employee: the design has a person picker and a detail view; ours is a top-12 list. Later list (feature).
- Configuration sheet: no speed tiers (owner dropped laptop tiers). The server sends configuration and count only.
- Condition by department: no damaged/missing counts per department row yet.

**Assets · Register**
- By person: rows now show "job title · department" (#350). What is left comes from the design's own markup (a broken tooltip attribute leaks text into Monitor cells and makes those rows taller) and from columns we keep (Rent a month, Form).
- By asset: serial lines, "Missing since" badges, the Condition column and the "unclear" label are content we keep. The design lists 35 items and the fixture 38.

**Assets · Requests**
- No "Left company" movement rows are recorded, and movement rows have no brand/model line. Forms have no "Prepared by" value. Later list.
- Our stage labels ("Waiting for a decision / for manager") and the "Ticket" source label differ from the design's wording.
- The design's "waiting for signatures" count may need a schema change for a print/signature state. Later list.

**Assets · Add dialog**
- Every field stays (owner rule), so the dialog has more fields than the design. At 390 the body scrolls inside the design's height.

**My assets · Raise, step 4**
- "Your signature" is disabled with the note that signing the request itself needs a schema change. Later list.

**People**
- Sample data differs (upcoming events, the attrition card's definition, "age known for N of M").
- No Holidays chip: there is no holiday data.
- At 390 the design's filter row is broken (its selects overlap on one line). The page wraps them properly; we do not copy the defect.

**Attendance (all views)**
- The design file is out of date, not the page. These product changes are deliberate and stay: the Import sheet view card, the Needs attention panel, the Payable column, the leave-reason charts replaced by a note (leave reasons are free text), the KPI chart under the number (10 Dec change), and "Days final this month".
- Only real layout bugs are fixed. The one found, sideways scroll in the Requests header at 390, was fixed in #349.

**My Team**
- It was restored as it was; there is no pixel target. The audit covers it.
