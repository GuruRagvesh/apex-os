# Apex OS — Green Theme ("TechnoEdge Green") Design Audit

A hand-over spec for anyone building a screen (for example the Sales CRM UI) that must match the Apex green theme exactly.

- **Source of truth:** `DESIGN.md` (the light/blue theme, confirmed 2026-11-23), plus the green decisions the product owner made on 2026-12-04.
- **What the code uses:** checked against `frontend/app/globals.css` (green block), `tickets-list.module.css` and `KanbanScreen.tsx` on 2026-12-05.
- **The one rule:** the green theme is the light theme with the **blue family swapped for green and black**. Font, sizes, spacing, corners, layout and every **status / priority / chart / timeline colour stay exactly the same** as the blue theme.

---

## 1. Brand and neutral colours (these change)

| Role | Blue theme | **Green theme** | Used for |
|---|---|---|---|
| Brand / primary | `#18468B` | **`#0B7A58`** | Every action button, selected state, links, active tab, avatars, selected chip outline, focus |
| Brand hover / pressed | `#000B2B` | **`#054A37`** | Button hover and pressed only |
| Brand soft (fill 8%) | `rgba(24,70,139,.08)` | **`rgba(11,122,88,.08)`** | Selected chip fill, hover wash on outline buttons |
| Brand soft (12%) | `rgba(24,70,139,.12)` | **`rgba(11,122,88,.12)`** | Soft brand backgrounds |
| Brand border | `rgba(24,70,139,.25)` | **`rgba(11,122,88,.25)`** | Accent borders (`.35` for strong borders) |
| Focus ring | `rgba(24,70,139,.35)` | **`rgba(11,122,88,.35)`** | 3px keyboard focus ring |
| Text — titles, body, numbers | `#0A1B42` (navy) | **`#0C0F0E`** (near-black) | Page/box titles, body text, numbers |
| Text — secondary | `#646C7C` | **`#565E5A`** | Labels, dates, placeholders, secondary text |
| Page background (wash) | `#F0F7FF` | **`#F8FCFA`** | Page, tiles inside a box, pop-up footers |
| Boxes / cards / pop-ups | `#FFFFFF` | `#FFFFFF` | Unchanged |
| Lines | `#E3E7EE` | **`#E4EAE6`** | Box edges, input borders, dividers |
| Sidebar | `#0A1B42` | **`#000000`** | Sidebar background |
| Sidebar selected item | white fill, navy text | **`#0B7A58` fill, white text** | Active nav item |
| Tooltip | navy `#0A1B42` | **`#0C0F0E`**, white 12px text | Hover tooltips (shadow `0 8px 24px rgba(12,15,14,.2)`) |

### Helper greens (allowed only where listed)

| Value | Only for |
|---|---|
| `#E7F4EE` | Hover fill of the white "New ticket" button on the hero |
| `#D3E3DB` | Border of controls sitting on the hero |
| `#053F30`, `#070A09`, `#3FB58C` | Stops of the hero gradient (below) — never on their own |

No other green, grey or black values. Old template greens (`#054A37` as text is allowed only on white hero buttons; `#0F8A63`, `#57C39B`, `#A9DCC6`, `#3A3F3C`, `#3E4541`, `#F6F7F3`, `#F4F6F4`, `#D4D9D6`) are **not** part of the theme.

## 2. Red (unchanged from DESIGN.md)

Red is only for destructive buttons, Urgent, overdue, unread count and errors. Never decoration.

| Role | Value |
|---|---|
| Destructive button (Delete / Reject / Remove) — filled, white text | `#B91C1C` |
| Unread count dot | `#B91C1C` |
| Overdue text | `#C25555` |
| Blocked tag | text `#8F2F2F` on `#FEF6F6` |

## 3. Colours that do NOT change (copy exactly)

Status is always colour **plus a word** (dot + label), never colour alone.

### 3.1 Attendance day types (day boxes use a 6% tint of the same colour)

| Present | Late | Absent | Half day | Regularized | Holiday | Weekly off | Needs review (diamond dot) |
|---|---|---|---|---|---|---|---|
| `#0D8A62` | `#C45C0A` | `#D94B68` | `#7C3AED` | `#218B52` | `#D9A514` | `#2767B0` | `#6F7F94` |

### 3.2 Productivity timeline segments (as coded in `timeline-v2/model.ts`)

| Segment | Colour |
|---|---|
| Working on a ticket | `#1677C8` |
| Rework | `#D45AA6` |
| Reviewing someone's ticket | `#F1B62B` |
| Waiting for review | `rgba(241,182,43,.3)` |
| Meeting | `#7857D8` |
| Break | `#F28C28` |
| Untracked | `#98A2B3` |
| Not logged out | stripes `repeating-linear-gradient(135deg,#C9CFD9 0 4px,#EEF1F5 4px 8px)` |
| Approved / completed | `#22A06B` |
| Became overdue | `#A91F3D` |
| Open (DESIGN.md) | `#9AAAC0` |
| Overdue (DESIGN.md) | `#DF3D55` |

Bars keep 6px corners, 9px in-bar labels and status-tinted borders (chart exception).

### 3.3 Ticket status (dot + word, no pill)

| Open | In progress | Under review | Done |
|---|---|---|---|
| `#9AAAC0` (grey — owner confirmed 2026-12-05) | **`#18468B` — stays blue in green** | `#E6C35C` | `#6CC08B` (text `#2E7D4F`) |

### 3.4 Priority badges (tinted pill with border) — Medium stays blue

| Priority | Text | Fill | Border |
|---|---|---|---|
| Urgent | `#B54848` | `#FEF6F6` | `#F8DCDC` |
| High | `#BC6A33` | `#FFF8F1` | `#F9E2CC` |
| Medium | `#18468B` | `#F0F7FF` | `#E3E7EE` |
| Low | `#977428` | `#FFFCEB` | `#F3E6B3` |

Notification-type colours and every chart colour also stay as in the blue theme.

## 4. Hero (page header band on Tickets, Kanban, and any list page with a hero)

- **Background:** `linear-gradient(105deg, #070A09 0%, #053F30 45%, #0B7A58 80%, #3FB58C 100%)`
- **Title and text:** white.
- **Controls on the hero (search, selects, filter buttons):** see-through: fill `rgba(255,255,255,.08)`, border `1px rgba(255,255,255,.16)`, white text, icons `rgba(255,255,255,.85)`, placeholder `rgba(255,255,255,.6)`.
  - Hover: fill `.14`, border `.28`. Focus: fill `.16`, border `.35`.
  - Dropdown options: `#0C0F0E` on white.
- **Pressed / selected hero button and "New ticket":** white fill, `#054A37` text and icon, white border; hover `#E7F4EE`.
- **KPI tiles on the hero:** stay white cards (12px badge + 20px number). Selected tile border `rgba(11,122,88,.6)`.

## 5. Type (unchanged)

- **Font:** Hyperlegible Sans (Atkinson Hyperlegible) for everything, sidebar included. No second font. (The owner's HTML templates use Inter — **do not** use Inter.)
- **Sizes / line heights:**

| Size | Used for |
|---|---|
| 40 / 48 | Hero greeting only |
| 28 / 36 | Page titles, hero KPI numbers |
| 20 / 28 | Box titles |
| 16 / 24 | Pop-up titles, every KPI number inside a box or pop-up, large hero buttons |
| 14 / 20 | Body, buttons, inputs, filters, nav items |
| 12 / 16 | Labels (KPI labels in caps), chips, badges, tooltips, table captions — nothing smaller |

- **Weights:** 400 body · 500 names in filters · 600 buttons · 700 titles and numbers.
- **Small section labels:** 12px bold, uppercase, letter-spacing 0.06em. Table numbers use tabular figures.

## 6. Shape, depth, spacing (unchanged, shadows tinted green)

- **Corners:** 20px boxes / pop-ups / drawers / hero · 14px anything inside a box · 12px buttons, inputs, menus, nav items, icon squares · round (9999px) chips, badges, avatars, counts. No other radius.
- **Shadows (green tint):**
  - Box: `0 1px 2px rgba(5,74,55,.04), 0 8px 24px rgba(5,74,55,.05)`
  - Hover: `0 8px 20px rgba(5,74,55,.10)`
  - Pop-up: `0 16px 40px rgba(5,74,55,.16)` (follows the same tint rule)
- **Spacing:** 4px grid (4 · 8 · 12 · 16 · 20 · 24 · 32). Inside a box 16–20px; between boxes 16px.
- **Breakpoints:** phone < 640px · sidebar becomes a drawer < 768px · side-by-side panels stack < 1280px. Works at zoom 50–300% and at 375px with no overlap or sideways scroll.

## 7. Components

### Buttons

| Kind | Green look |
|---|---|
| Primary | Filled `#0B7A58`, white text, hover `#054A37` |
| Secondary (Cancel, Back) | White, `#0B7A58` text, 1px `#0B7A58` border; hover fill `rgba(11,122,88,.08)` |
| Text link | No fill, `#0B7A58` text |
| On hero | White fill, `#054A37` text |
| Destructive (Delete / Reject / Remove only) | Filled `#B91C1C`, white text |
| Disabled | Same button at 50% opacity, reason in a tooltip |

Heights: 48px (hero daily essentials only, 16px text) · 40px default (top bar, pop-up actions, inputs, 40×40 icon buttons) · 32px (box-header filters, chips, small card actions). Text 14px semibold, padding 12–16px, radius 12px.

### Chips, tags, counts

- **Filter chip:** white pill, 1px `#E4EAE6` border, colour dot, 12px text. Selected = `#0B7A58` outline + `rgba(11,122,88,.08)` fill.
- **Tag:** wash `#F8FCFA` pill, `#0C0F0E` 12px text.
- **Count:** white pill, 1px line border, `#0B7A58` bold number.
- **Unread:** red `#B91C1C` circle, white 12px number (9+ max).
- **Person filter:** 32px, no shadow, 24px round avatar (photo or initials), name 14px.

### Icons

Lucide outline only, stroke 1.8, round ends, one colour (the colour of the text beside it). Sizes 16 in buttons/chips · 18 sidebar · 20 top bar and pop-up headers. Icon squares: solid `#0B7A58` with a white icon (quick actions only). No light-green squares, no gradients or filled icons.

### Pop-ups

- **Scrim:** full-screen translucent backdrop with a light blur over the **whole** screen, top bar included.
- **Info pop-ups:** click outside, Escape or × closes them.
- **Pop-ups with inputs or forms:** only × or Cancel close them.
- **Confirmations:** Escape = safe cancel; clicking outside does nothing.
- **Blocking screens** (break, meeting): only their own actions close them.

### Box header order (default)

Title row → controls row 12px below (controls 8px apart, filters + action at the right; list search starts at the left) → content. A single ×, one action or a toggle may sit on the title row.

## 8. Ready-to-paste CSS variables

```css
/* TechnoEdge Green — scope to the green theme root */
[data-palette="green"] {
  --bg-primary: #F8FCFA; --bg-secondary: #FFFFFF; --bg-tertiary: #F8FCFA;
  --surface-card: #FFFFFF; --surface-elevated: #FFFFFF; --surface-sunken: #F8FCFA;
  --border-primary: #E4EAE6; --border-secondary: #E4EAE6; --border-subtle: #E4EAE6;
  --text-primary: #0C0F0E; --text-secondary: #565E5A; --text-tertiary: #565E5A;
  --accent: #0B7A58; --accent-hover: #054A37; --accent-text: #0B7A58;
  --accent-subtle: rgba(11,122,88,.08); --accent-border: rgba(11,122,88,.25); --accent-ring: rgba(11,122,88,.35);
  --danger: #B91C1C;
  --radius-lg: 20px; --radius: 14px; --radius-sm: 12px;
  --shadow-card: 0 1px 2px rgba(5,74,55,.04), 0 8px 24px rgba(5,74,55,.05);
  --shadow-md: 0 8px 20px rgba(5,74,55,.10);
  --shadow-pop: 0 16px 40px rgba(5,74,55,.16);
  --apex-sidebar: #000000; --apex-nav-active-bg: #0B7A58; --apex-nav-active-text: #FFFFFF;
  --apex-hero: linear-gradient(105deg, #070A09 0%, #053F30 45%, #0B7A58 80%, #3FB58C 100%);
  --font-sans: 'Hyperlegible Sans', 'Atkinson Hyperlegible', system-ui, sans-serif;
}
```

Variable names match the Apex app (`globals.css`), so a screen that reads these variables switches theme without code changes. Never hard-code a blue or navy; if a colour must be hard-coded, read it through a variable with the blue value as the fallback, for example `var(--apex-brand, #18468B)`.

## 9. Audit findings — mismatches to know about

1. **Ticket "Open" colour — settled.** DESIGN.md said `#6CC08B` (same green as Done); the Kanban code uses grey `#9AAAC0`. The owner chose grey on 2026-12-05, and DESIGN.md is now updated to match.
2. **Green is built on 5 screens only:** Tickets list, New ticket, Ticket details, Kanban, plus the shared tooltip/back button on those pages. Every other Apex page still shows blue in the green theme. The CRM should follow this document, not screenshots of unconverted pages.
3. **DESIGN.md §8 still lists the green palette as "open".** The values here are the owner's 2026-12-04 decisions as built; DESIGN.md has not been updated yet.
4. **Pop-up shadow** in green is not yet in the code; the green tint above follows the same rule as the box/hover shadows.
5. **Still open with the owner:** Reject as red outline (templates) vs red filled (DESIGN.md) — this audit uses **red filled**; the Dark theme palette.

## 10. Checklist for the CRM build

- [ ] Only the colours in sections 1–3 appear; the brand blue `#18468B` is gone except Medium priority and In progress status.
- [ ] Sidebar is black with a green selected item and white text.
- [ ] Page wash `#F8FCFA`, white boxes, `#E4EAE6` lines, `#0C0F0E` text, `#565E5A` secondary text.
- [ ] Hyperlegible Sans everywhere; only 12/14/16/20/28 (+40 hero greeting).
- [ ] Corners 20/14/12/round; shadows green-tinted.
- [ ] Buttons 48/40/32 high; primary green, Cancel green outline, destructive red filled.
- [ ] Status, priority, attendance, timeline and chart colours copied unchanged, always with a word.
- [ ] Pop-ups blur the whole screen; form pop-ups close only via × / Cancel.
- [ ] Works at 375px and at 50–300% zoom with no overlap.
