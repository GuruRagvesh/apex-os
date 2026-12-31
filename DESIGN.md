# Apex OS — DESIGN.md

The rules every screen follows. Every new feature, page or pop-up uses these values. If something you need isn't here, ask before inventing a new value.

Status: **confirmed by the product owner on 2026-11-23** unless marked _Open_.
Visual reference: the design canvas, page 10 "Design decisions" (boards *Pick by looking*, *Sidebar navy palette* option 1, and *Design decisions*).

---

## 0. Ground rules

0. **Colours follow the theme (owner, 2026-12-29).** The blues below are for the Blue theme. In the Green theme the same parts are green: see [DESIGN-GREEN.md](DESIGN-GREEN.md). Build with the theme variables (`var(--accent)`...), never a fixed blue or green, and check both themes.

1. **Restyling never removes logic.** If a control is removed or merged, its job moves to the control that stays (filters, pickers, steps such as months → days → day record).
2. **Minimal words.** No helper or explanation lines under titles. Details go in a hover tooltip. Labels name the thing ("Leave Analysis", not "Click here").
3. **Same fix everywhere.** A UI rule applies to every role (Employee, TL, Manager, HR, Admin, Super Admin) and every theme that shows that element.
4. **Nothing overlaps.** Every screen must work at browser zoom 50–300%, on tablet and on phone (375px), with no overlap, cut text or sideways page scroll.
5. **Only the values below.** No new hex colours, font sizes, corner sizes or heights.

---

## 1. Colour

### 1.1 The palette — 7 colours (plus black for the dark theme)

| Name | Value | Used for |
|---|---|---|
| Blue | `#18468B` | Every action button, selected state, links, avatars, selected chip outline (fill = this blue at 8%) |
| Navy | `#0A1B42` | Sidebar, selected sidebar text, page and box titles, body text, numbers, tooltips |
| Ink | `#000B2B` | **Button hover / pressed only** |
| Wash | `#F0F7FF` | Page background, tiles inside a box, pop-up footers |
| White | `#FFFFFF` | Boxes, cards, pop-ups, top bar, selected sidebar strip, text on blue |
| Light grey | `#E3E7EE` | Every line: box edges, input borders, dividers |
| Mid grey | `#646C7C` | Small labels, dates, placeholders, secondary text |
| Black | `#000000` | Dark theme only |

No other neutral or brand colour is allowed. Removed for good: deep blue `#03276B`, dark grey `#2A303B`, and every other blue/navy tint used on Home before 2026-11-23 (`#13396F`, `#E6EEF9` as a fill, `#F2F7FD`, `#F7FAFE`, `#DCE7F4`, `#E6EEF8`, `#EDF3FA`, `#1C335C`, `#4F6A93`).

### 1.2 Red is reserved

Red is used **only** for: destructive buttons (Delete / Reject / Remove), Urgent priority, overdue, unread count, errors. Never as decoration.

| Role | Value |
|---|---|
| Destructive button | `#B91C1C` (white text) |
| Unread count dot | `#B91C1C` |
| Overdue text | `#C25555` |

### 1.3 Status colours — meaning never changes

Status is always **colour + word** (a dot plus the label), never colour alone.

**Attendance day types** (calendar dots, chips; day boxes use a 6% tint of the same colour):

| Present | Late | Absent | Half day | Regularized | Holiday | Weekly off | Needs review |
|---|---|---|---|---|---|---|---|
| `#0D8A62` | `#C45C0A` | `#D94B68` | `#7C3AED` | `#218B52` | `#D9A514` | `#2767B0` | `#6F7F94` |

**Productivity timeline segments:**

| Open | Ticket / in progress | Review | Rework | Completed | Meeting | Break | Untracked | Overdue | Review overdue |
|---|---|---|---|---|---|---|---|---|---|
| `#9AAAC0` | `#1677C8` | `#F1B62B` | `#D45AA6` | `#22A06B` | `#7857D8` | `#F28C28` | `#98A2B3` | `#DF3D55` | `#A91F3D` |

**Ticket status** — coloured dot + word, no pill: Open `#9AAAC0` (grey, confirmed 2026-12-05) · In Progress `#18468B` · Under Review `#E6C35C` · Done `#6CC08B`.

**Priority badges** — tinted pill with a border:

| Priority | Text | Fill | Border |
|---|---|---|---|
| Urgent | `#B54848` | `#FEF6F6` | `#F8DCDC` |
| High | `#BC6A33` | `#FFF8F1` | `#F9E2CC` |
| Medium | `#18468B` | `#F0F7FF` | `#E3E7EE` |
| Low | `#977428` | `#FFFCEB` | `#F3E6B3` |

---

## 2. Type

Font: **Atkinson Hyperlegible** for everything, sidebar included. No second font.

Five sizes, plus one display size for the hero greeting:

| Size / line height | Used for |
|---|---|
| **40 / 48** | Hero greeting only ("Good morning, Subrat") |
| 28 / 36 | Page titles; hero KPI numbers |
| 20 / 28 | Box titles (Attendance, The Trailer, Productivity Timeline — all equal) |
| 16 / 24 | Pop-up titles; **every KPI number inside a box or pop-up** (Trailer, timeline totals, Leave Analysis); large hero buttons |
| 14 / 20 | Body text, buttons, inputs, filters, nav items |
| 12 / 16 | Labels (KPI labels in caps), chips, badges, tooltips, table captions |

KPI numbers in the boxes below the hero are all the same size (16 bold) with a 12px caps label; only the hero KPIs are bigger (28).

Weights: 400 body · 500 names in filters · 600 buttons · 700 titles and numbers. Small section labels: 12px bold, uppercase, letter-spacing 0.06em. Numbers in tables use tabular figures.

---

## 3. Shape — corners (4 sizes only)

| Radius | Used for |
|---|---|
| **20px** | Boxes / panels, pop-ups, drawers, hero |
| **14px** | Anything inside a box: tiles, day boxes, cards in a box, sidebar inner card |
| **12px** | Buttons, inputs, dropdowns, menus, nav items, icon squares |
| **round** (`9999px`) | Chips, badges, tags, avatars, counts |

Old values map as: 16 → 14, 10 → 12. No other radius is allowed.

Depth — 3 shadow levels only:

| Level | Shadow |
|---|---|
| Box | `0 1px 2px rgba(0,11,43,.04), 0 8px 24px rgba(0,11,43,.05)` |
| Hover | `0 8px 20px rgba(0,11,43,.10)` |
| Pop-up | `0 16px 40px rgba(0,11,43,.16)` |

Glass (light blur) only on the hero tiles and behind pop-ups; never on tables or text boxes.

---

## 4. Buttons

### 4.1 Kinds

| Kind | Look | When |
|---|---|---|
| Primary | Filled `#18468B`, white text, hover `#000B2B` (ink) | The main action (Save, Leave Analysis, New ticket, Approve) |
| Secondary | White, `#18468B` text, 1px `#18468B` border | Cancel, Back, secondary actions |
| Text | No fill, `#18468B` text | Small links ("View requests") |
| On hero | White, navy `#0A1B42` text | Buttons sitting on the hero sky (Start Work) |
| Destructive | Filled `#B91C1C`, white text | **Only** Delete, Reject, Remove — usually inside a confirm pop-up next to a Cancel |
| Disabled | The same button at 50% opacity, reason in a tooltip | Not allowed right now |

### 4.2 Sizes (3 heights)

| Height | Used for |
|---|---|
| **48px** | Daily essentials on the hero only: Start Work, Quick access. Text 16px, padding 20px |
| **40px** | Default: top bar (search, New ticket, bell), pop-up actions, form inputs, icon-only buttons (40×40) |
| **32px** | Filters and actions in a box header (person filter, month filter, Leave Analysis), filter chips, small actions inside a card ("Save notes"). Text 14px (12px for chips) |

Text 14px semibold, side padding 12–16px, radius 12px.

---

## 5. Chips, badges, tooltips

- **Person filter:** the same in every box — 32px, no shadow, 24px round avatar showing the person's photo when there is one, otherwise their initials; name 14px.

- **Filter chip:** white pill, 1px light grey border, colour dot, 12px. Selected = `#18468B` outline + `#18468B` at 8% fill.
- **Priority badge:** see 1.5.
- **Tooltip:** navy `#0A1B42`, white 12px text, 12px radius; on hover / keyboard focus only; hidden on touch screens (`@media (hover:none)`); hidden tooltips use `display:none` so they never take space. Pattern: `.apex-tip-host` + `.apex-tip`. Home hero only: wash `#F0F7FF` with navy text.
- **Tag:** wash pill, navy 12px text. **Count:** white pill, 1px line border, blue bold number. **Unread:** small red circle with white 12px number (9+ max).

---

## 6. Icons

- **Style: flat outline only.** Lucide icons, stroke `1.8`, round ends, one colour. No glass, gradient, 3D or filled/duotone icons.
- **Sizes:**

  | Size | Where |
  |---|---|
  | 16px | Inside buttons and chips |
  | 18px | Sidebar nav items |
  | 20px | Top bar and pop-up headers |

- **Colour:** the icon takes the colour of the text beside it (white in filled buttons, blue in outline buttons).
- A status is never shown by an icon alone.
- **Icon squares:**
  - **Only** solid primary-blue squares (white icon, 12px radius) on quick actions such as Get Things Done.
  - No light-blue squares anywhere — pop-up header icons are plain blue icons.

---

## 7. Layout and screens

- Breakpoints: phone < 640px · sidebar becomes a drawer < 768px · side-by-side panels stack < 1280px.
- **Page hero (Tickets, Kanban):** gradient from deep navy on the left to a soft teal on the right: `#142A73` → `#2A4DB0` → `#2E7FC4` → `#A9E5E3` (canvas page 13, option B, chosen 2026-11-25). White title; title row with white "on hero" buttons; the filters; then small stage KPI tiles (12px badge + 20px number in blue `#18468B`, hover explains the stage). Selected tile = light blue border + wash fill, no dark ring. Stages: All, Open, In progress, Under review, Done, Overdue (red badge). On Tickets a tile filters the list (Overdue replaces the Overdue chip); on Kanban a stage tile slides the board to that lane and Overdue is a count only.
- **Stage badges:** status as a tinted badge with a light border and coloured text — Open grey, In progress blue, Under review yellow, Done green (same style as priority badges). Used for Kanban lane titles and the hero KPI tiles.
- **Two-column pages stretch together:** columns are proportional (main 1.3 : side 1, side at least 360px), never one fixed-width column. When the sidebar is tucked to icons, both columns grow by the same share (e.g. ticket details, asset ticket).
- The Home calendar sizes itself by its own width (container query `apexcal`): full ≥ 650px, tighter 540–649px, compact (date + dot) < 540px.
- Pop-ups that sit inside animated or scrolling wrappers render through a portal to `document.body`.
- **Modal interaction policy:** every modal declares one semantic dismissal policy; do not wire backdrop and Escape behavior independently.
  - `informational` — backdrop, Escape and × close it.
  - `data-entry` — backdrop and Escape do nothing; × or Cancel closes it. If dirty-state confirmation is added, it belongs on those explicit exits.
  - `confirmation` — decision buttons are primary; Escape performs the safe cancel action; backdrop does nothing.
  - `blocking` — the required workflow actions are the only exits. Break, meeting, punch consent and must-read system surfaces use this policy where applicable.
  - Modal backdrops use a full-viewport translucent navy scrim plus light blur. They never inherit page-stack margins, and screen-freeze surfaces are not selected by the modal backdrop styling merely because they are fixed to the viewport.
  - New shared pop-ups use `ModalDismissPolicy` from `@apex/shared-ui`; compatibility flags such as `closeOnOutside` must not be introduced in new components.
- Spacing on a 4px grid (4 · 8 · 12 · 16 · 20 · 24 · 32). Inside a box 16–20px; between boxes 16px.
- **Box header order — the default, not a fixed rule** (pick per box, whichever looks less crowded):
  1. **Title row:** usually the title only.
  2. **Controls row:** 12px under the title, controls 8px apart. Filters and the action button sit together at the right end of the row (Attendance: person, month, Leave Analysis; Productivity Timeline: person, month). Search and filters on a list box start from the left (Tickets list).
  3. **Content:** KPIs, then the chart, calendar or list.
- A single control may sit at the right of the title row when a second row would only waste space:
  - **Close (×):** pop-ups and inline boxes (My ticket defaults).
  - **Attendance (Home):** title on the left; person, month, Colours and Leave Analysis on the right, all on one line; they wrap only when there is no room (owner, 29 Dec 2026).
  - **One action:** the Review box keeps Pause review beside its title; Default tickets keeps its chips, View all and Customize on one line.
  - **A toggle with its buttons:** a ticket card puts Task / Query / Help on the same row as Duplicate and Remove.
- Fixed cases:
  - **Home hero:** Break and Meeting sit at the right of the greeting line.
  - **Live updates strip (announcements, under the hero):** stays one line — label, scrolling news, then the +, edit and list buttons.
- **Top bar (left to right):**
  - Logo
  - Search
  - Department
  - Quick access (icon only, opens the side drawer)
  - Bell

  The bell pop-up has two tabs, Notifications and Achievements. The top bar has no New ticket button and no workday status.

---

## 8. Themes

Three themes:

1. **Light** — blue and white (this document).
2. **Dark** — black, grey and white.
3. **Green** — white base with green and black as the main colours, a little grey.

Dark and Green values get their own sections once their palettes are picked.

Green theme: day colours are in `DESIGN-GREEN.md`, night (black) colours in `DESIGN-GREEN-NIGHT.md`.

---

## Allowed exceptions

- **Charts** (Productivity Timeline bars): bar segments keep their 6px corners, 9px in-bar labels and status-tinted borders, because they are data marks, not UI.
- **Review marker:** the "Needs review" calendar dot is a small rotated square (diamond), so it differs by shape as well as colour.
- **Tiles that are buttons** (calendar day boxes, KPI tiles, hero KPI cards, the sidebar profile row) follow tile sizes, not the 40/32 button heights.
- **Hero:** text on the sky image is white.
- **Disabled:** a disabled control shows at 50% opacity (e.g. New ticket before the workday starts).

## Open items

1. Dark theme palette (black, grey, white) — to be picked from visual options.
2. Green theme palette (white, green, black, a little grey) — to be picked from visual options.
