# Apex OS — Green Theme, Night Mode

The rules for the black version of the green theme. Every Apex page uses them now. The Sales CRM uses the same rules later, **only when the owner says "apply it to the CRM"**.

- **Picked by the owner:** "A · Pure black", 28 Dec 2026.
- **See it:** Apex OS canvas, page 39. Boards 1–13 Tickets, 14–17 Kanban, 18–22 Projects, 23–27 Home, 28–33 My Attendance and Leave, 34–38 Request to HR, 39–47 Calendar.
- **In the code:** `frontend/app/night.css`. The switch is `frontend/components/layout/day-night-toggle.tsx`.
- **Builds on:** `DESIGN.md` (sizes, corners, buttons, wording) and `DESIGN-GREEN.md` (the day colours). Only what changes at night is here.

| Part | Status, 28 Dec 2026 |
|---|---|
| Tickets, Kanban, Projects | Approved. Built in the local app |
| Home | Built in the local app from boards 23B and 23I (29 Dec 2026), not committed. Timeline bars are glossy greens and greys, 10px words (shades in `timeline-v2.module.css`, meanings on board 23H); day numbers take their status colour, 38% at night and 45% by day; Attendance title, filters, Colours list and Leave Analysis on one line; gift beside the balloons; Best and Low days are filter boxes; no blue in the pop-ups. Phone board 27 still shows the older look |
| My Attendance, Leave | Built in the local app from boards 28–33 (29 Dec 2026), not committed. Day boxes take 18% of their status colour. "Working" is green. Status pills and message boxes (`.ui-tone-*`) have night colours in `night.css` section 8 |
| Request to HR (`/my-assets`) | Built in the local app from boards 34–38 (29 Dec 2026), not committed. Colours in `my-assets.module.css`; new `--nm-red-dot` (steps of a rejected request). The printable asset form it opens has no night colours |
| Calendar (`/calendar`) | Built in the local app from boards 39–47 (30 Dec 2026), not committed. New look for day and night, and in the Blue theme's colours by day. Styles in `platforms/workforce/calendar/overview/frontend/screens/calendar.module.css`. An item is a light tint laid over the box colour, so grid lines never show through it |
| Other Apex pages | Not drawn yet |
| Sales CRM (section 8) | Prepared here. Not drawn, not built |
| Blue theme night | Later. It gets its own guide |

---

## 1. The rules

1. **Only colours change.** Layout, sizes, words, icons and what a button does stay the same as Day.
2. **Day never changes.** Night colours show only when the switch is on Night.
3. **White becomes black. Green stays green. Grey gets lighter. Status colours get softer.**
4. **Two greens, two jobs.** Light green `#3FB58C` is for words, lines and icons. Brand green `#0B7A58` is for filled shapes with white text. Never put white text on `#3FB58C`: it is too hard to read.
5. **No shadows on boxes.** A thin line separates them. Only pop-ups, open lists and hover text have a shadow.
6. **Status is always colour and a word,** the same as Day.
7. **Canvas first.** Draw a page here before building it, and wait for the owner's yes.

---

## 2. Main colours

| Used for | Day | Night | Name in the code |
|---|---|---|---|
| Page | `#F8FCFA` | `#000000` | `--bg-primary` |
| Box, card, pop-up, top bar | `#FFFFFF` | `#0E1110` | `--surface-card` |
| Input, tag, tile in a box, pop-up footer | `#F8FCFA` | `#161A18` | `--bg-tertiary` |
| Every line | `#E4EAE6` | `#262C29` | `--border-primary` |
| Titles, text, numbers | `#0C0F0E` | `#F2F5F3` | `--text-primary` |
| Labels, dates, hints | `#565E5A` | `#9AA39E` | `--text-secondary` |
| Links, outline buttons, icons, big numbers | `#0B7A58` | `#3FB58C` | `--accent` |
| Filled buttons, avatars, selected menu page | `#0B7A58` | `#0B7A58` | `--nm-fill` |
| Filled button, mouse on it | `#054A37` | `#054A37` | `--nm-fill-hover` |
| Soft green behind a chosen row | `rgba(11,122,88,.08)` | `rgba(63,181,140,.14)` | `--accent-subtle` |
| Keyboard focus ring, 3px | `rgba(11,122,88,.35)` | `rgba(63,181,140,.45)` | `--accent-ring` |
| Line round an open list or a dragged card | `#E4EAE6` | `rgba(154,163,158,.6)` | `--nm-list-line` |
| Hover text box | `#0C0F0E`, white words | `#D3D9D6`, `#0C0F0E` words | `--nm-tip`, `--nm-tip-text` |
| Behind a pop-up | dark tint and blur | `rgba(0,0,0,.6)` and blur | — |
| Scroll bar | light | `#262C29`, `#3A423E` with the mouse on it, no end arrows | — |

**Shadow** for pop-ups and open lists: `0 16px 40px rgba(0,0,0,.6)`.

---

## 3. Status and message colours

| Colour | Words | Fill | Line | Used for |
|---|---|---|---|---|
| Red | `#F07171` | `rgba(185,28,28,.2)` | `rgba(242,155,155,.35)` | Overdue, Urgent, Blocked, At risk, errors |
| Orange | `#F0A877` | `rgba(188,106,51,.22)` | `rgba(240,168,119,.35)` | High |
| Yellow | `#E6C35C` | `rgba(151,116,40,.24)` | `rgba(230,195,92,.35)` | Under review, Low, On hold, Needs review |
| Blue | `#8DB4F0` | `rgba(24,70,139,.28)` | `rgba(141,180,240,.35)` | In progress, Medium, Active |
| Green | `#6CC08B` | `rgba(108,192,139,.14)` | `rgba(108,192,139,.5)` | Done, Completed, Healthy |
| Grey | `#9AAAC0` | `rgba(154,170,192,.14)` | `rgba(154,170,192,.6)` | Open, Cancelled, Archived, No work |

- **The dot** before a word uses the same colour as the word. The blue dot is `#5B8FE0`.
- **Delete, Reject, Remove** stay filled red `#B91C1C` with white words. With the mouse on them: `#991818`.
- **The unread number** stays `#B91C1C` with white.
- **Chart colours** stay as in Day, unless one is too dark to see on `#0E1110`. Then use the next lighter shade of the same colour.

---

## 4. Parts of a page

| Part | At night |
|---|---|
| **Page header** | Same green gradient as Day: `linear-gradient(105deg, #070A09 0%, #053F30 45%, #0B7A58 80%, #3FB58C 100%)`. See-through search and filters, white title |
| **Count boxes in the header** | `#0E1110`, line `#262C29`, number `#3FB58C`. Chosen or mouse on it: line `#3FB58C` |
| **Main button in the header** (New ticket, New project) | White, words `#054A37`. Mouse on it: `#E7F4EE` |
| **Side menu** | Black, the same as Day. Chosen page `#0B7A58`. Mouse on it: `rgba(134,214,178,.2)` |
| **Top bar** | `#0E1110`, line `#262C29`. The company logo sits on a small white tile |
| **Filled button** | `#0B7A58`, white words. Mouse on it: `#054A37` |
| **Outline button** (Cancel, Back, Edit) | Words and line `#3FB58C`. Mouse on it: `rgba(63,181,140,.14)` |
| **Turned-off button** | The same button at half strength |
| **Input** | `#161A18`, line `#262C29`, hint `#9AA39E`. Focus: green ring |
| **Open list** | `#0E1110`, light grey line round it. Chosen row: green words and a tick |
| **Pop-up** | `#0E1110`, footer `#161A18`, line `#262C29` |
| **Progress bar** | `#0B7A58` on `#161A18` |
| **Overlapping photos** | A 2px ring in the box colour, `#0E1110` |
| **Dragged card** | Light grey line. The lane under it gets a `#3FB58C` line |
| **Loading shapes** | `#161A18` to `#232826` and back |
| **Import, Export, Upload** | A plain arrow, no line under it |
| **Signing box, letters, printing** | Stay white. The ink is black |

A button must not move when the mouse is on it. Only its colour changes.

**Say each thing once (owner, 28 Dec 2026).** Do not repeat a coloured badge or count on the same page, or show on a list what belongs inside the item. Project cards show active tickets only; the health badge on a project page is in Details only. This holds for Day too.

**Page numbers** sit in the bottom right corner, with room below them so the workday widget never covers them.

---

## 5. The Day / Night switch

- It sits in the **top bar only**. Sun is Day, moon is Night. On a phone it is one button.
- Each person's choice is kept for them on that browser, and every page with night colours follows it.
- It shows only on pages that have night colours, and only in the green theme for now.

---

## 6. Colours to copy (Apex)

These are the values in `night.css`. **That file is the one the app uses.** If a value changes, change it there and here together.

```css
/* Green theme at night */
--bg-primary: #000000; --bg-secondary: #0E1110; --bg-tertiary: #161A18;
--surface-card: #0E1110; --surface-elevated: #0E1110; --surface-sunken: #161A18;
--border-primary: #262C29; --border-secondary: #262C29; --border-subtle: #262C29;
--text-primary: #F2F5F3; --text-secondary: #9AA39E; --text-tertiary: #9AA39E;
--accent: #3FB58C; --accent-hover: #054A37; --accent-text: #3FB58C;
--accent-subtle: rgba(63,181,140,.14); --accent-border: rgba(63,181,140,.35); --accent-ring: rgba(63,181,140,.45);
--shadow-sm: none; --shadow-card: none; --shadow-md: 0 16px 40px rgba(0,0,0,.6);
--nm-fill: #0B7A58; --nm-fill-hover: #054A37; --nm-on-white: #054A37;
--nm-box: #0E1110; --nm-list-line: rgba(154,163,158,.6); --nm-tip: #D3D9D6; --nm-tip-text: #0C0F0E;
--nm-grey: #9AA39E;
--nm-red: #F07171; --nm-red-bg: rgba(185,28,28,.2); --nm-red-line: rgba(242,155,155,.35);
--nm-orange: #F0A877; --nm-orange-bg: rgba(188,106,51,.22); --nm-orange-line: rgba(240,168,119,.35);
--nm-yellow: #E6C35C; --nm-yellow-bg: rgba(151,116,40,.24); --nm-yellow-line: rgba(230,195,92,.35);
--nm-blue: #8DB4F0; --nm-blue-dot: #5B8FE0; --nm-blue-bg: rgba(24,70,139,.28); --nm-blue-line: rgba(141,180,240,.35);
--nm-green: #6CC08B;
```

---

## 7. Adding night to an Apex page

1. Draw it on canvas page 39 and wait for the owner's yes.
2. In the page's code, replace each fixed colour with a night name and keep the day colour as the backup: `color: var(--nm-red, #C25555)`. Day then looks exactly the same.
3. Add the page's address to `hasNightColours` in `day-night-toggle.tsx`. The switch and the colours turn on together.
4. Look at the page in Day and Night: normal, empty, loading, error, every pop-up and list, mouse hover, and phone (375px).
5. Check that the blue theme has not changed.

---

## 8. Sales CRM — for later

**Do not change any CRM file until the owner says so.** This section is ready for that day.

### 8.1 How the CRM works today

- The CRM has its own colour names: `--nb-…`, `--color-…` and `--crm-…`. They are all in `platforms/business/sales-crm/shell/frontend/styles/tokens.module.css`.
- It already follows the Apex green theme. In green it is always Day (`shell/frontend/lib/theme.tsx`).
- So most of the CRM can turn black from **one new block of colours** in that file. The rest is in 8.4.

### 8.2 The CRM's colours at night

Put this after the CRM's green block and its rules for inputs, so that it wins.

```css
:global(html[data-palette="green"][data-mode="night"]) .salesCrmRoot {
  /* Brand. Light green for words and lines; see 8.4 step 2 for filled shapes. */
  --nb-brand: #3FB58C; --nb-brand-hover: #054A37; --nb-on-brand: #FFFFFF;
  --nb-brand-soft: rgba(63,181,140,.14); --nb-brand-soft-line: rgba(63,181,140,.35);
  --nb-focus-ring: 0 0 0 3px rgba(63,181,140,.45);
  --color-primary: #3FB58C; --color-primary-hover: #054A37; --color-primary-text: #3FB58C; --color-primary-dark: #3FB58C;
  --color-primary-soft: rgba(63,181,140,.14); --color-primary-50: rgba(63,181,140,.14);
  --color-primary-light: rgba(63,181,140,.35); --color-primary-100: rgba(63,181,140,.45);

  /* Page, boxes, lines, text */
  --nb-page: #000000; --nb-card: #0E1110; --nb-table-head: #161A18; --nb-overlay: rgba(0,0,0,.6);
  --nb-line: #262C29; --nb-hairline: #262C29; --nb-kpi-edge: #262C29;
  --nb-text: #F2F5F3; --nb-muted: #9AA39E;
  --color-bg: #000000; --color-bg-elevated: #0E1110; --color-surface: #0E1110;
  --color-surface-hover: #161A18; --color-surface-muted: #161A18; --color-surface-active: rgba(63,181,140,.14);
  --color-table-head: #161A18;
  --color-border: #262C29; --color-border-strong: #262C29; --color-border-light: #262C29; --color-border-hover: #3FB58C;
  --color-text-primary: #F2F5F3; --color-text-secondary: #9AA39E; --color-text-muted: #9AA39E; --color-text-inverse: #FFFFFF;

  /* Side panel */
  --nb-panel-hover: rgba(134,214,178,.2);

  /* Messages */
  --color-success: #3FB58C; --color-success-soft: rgba(63,181,140,.14); --color-success-50: rgba(63,181,140,.14); --color-success-200: rgba(63,181,140,.35);
  --color-info: #3FB58C; --color-info-soft: rgba(63,181,140,.14); --color-info-50: rgba(63,181,140,.14); --color-info-200: rgba(63,181,140,.35);
  --color-warning: #A3DCC5; --color-warning-soft: rgba(163,220,197,.12); --color-warning-50: rgba(163,220,197,.12); --color-warning-200: rgba(163,220,197,.3);
  --color-danger: #F07171; --color-danger-soft: rgba(185,28,28,.2);
  --color-error: #F07171; --color-error-50: rgba(185,28,28,.2); --color-error-200: rgba(242,155,155,.35);
  --nb-alert: #F07171; --nb-alert-ink: #F07171; --nb-alert-soft: rgba(185,28,28,.2);
  --crm-destructive: #B91C1C; --crm-destructive-hover: #991818; --crm-positive: #3FB58C;

  /* Stage and priority tags */
  --crm-stage-blue-bg: rgba(63,181,140,.14); --crm-stage-blue-text: #3FB58C; --crm-stage-blue-line: rgba(63,181,140,.35);
  --crm-stage-navy-bg: rgba(163,220,197,.12); --crm-stage-navy-text: #A3DCC5; --crm-stage-navy-line: rgba(163,220,197,.3);
  --crm-stage-solid-bg: #0B7A58; --crm-stage-solid-text: #FFFFFF;
  --crm-priority-medium-bg: rgba(63,181,140,.14); --crm-priority-medium-text: #3FB58C; --crm-priority-medium-line: rgba(63,181,140,.35);
  --crm-priority-high-bg: rgba(185,28,28,.2); --crm-priority-high-text: #F07171; --crm-priority-high-line: rgba(242,155,155,.35);

  /* Charts */
  --color-accent: #3FB58C; --color-accent-soft: rgba(63,181,140,.14); --color-accent-light: #A3DCC5;
  --crm-data-primary: #3FB58C; --crm-data-primary-light: #74C6A6; --crm-data-accent: #A3DCC5;
  --crm-data-fill: #0B7A58; --crm-data-on-fill: #FFFFFF;
  --crm-data-soft: rgba(63,181,140,.14); --crm-data-soft-line: rgba(63,181,140,.35); --crm-track: #161A18;
  --nb-accent: #3FB58C;
  --nb-series-1: #3FB58C; --nb-series-2: #A3DCC5; --nb-series-3: #0B7A58; --nb-series-4: #D3D9D6; --nb-series-5: #23936C; --nb-series-6: #6B746F;
  --nb-funnel-1: #E7F4EE; --nb-funnel-2: #C5E8DA; --nb-funnel-3: #9FD9C2; --nb-funnel-4: #74C6A6; --nb-funnel-5: #45AE88; --nb-funnel-6: #23936C; --nb-funnel-7: #0B7A58;

  /* Shadows */
  --nb-shadow-hero: none; --nb-shadow-kpi: none; --nb-shadow-tab: none;
  --shadow-sm: none; --shadow-md: none; --shadow-lg: 0 16px 40px rgba(0,0,0,.6); --shadow-xl: 0 16px 40px rgba(0,0,0,.6);
  --crm-shadow-card: none; --crm-shadow-hover: none; --crm-shadow-pop: 0 16px 40px rgba(0,0,0,.6); --crm-shadow-tooltip: 0 8px 24px rgba(0,0,0,.5);
}
```

**Stay the same as Day:** the page header gradient (`--nb-hero-…`), the black side panel (`--nb-panel…`, except its hover), and all sizes and corners.

### 8.3 Dashboard charts

These names are set in `dashboard/frontend/styles/sales-analytics.module.css`, on its `.workspace` part, so their night values go in that file.

```css
:global(html[data-palette="green"][data-mode="night"]) .workspace {
  /* Heat map: nothing is dark, a lot is bright. */
  --nb-blue-0: #161A18; --nb-blue-1: #0E2E24; --nb-blue-2: #0B4534; --nb-blue-3: #0B6047; --nb-blue-4: #0B7A58; --nb-blue-5: #23936C; --nb-blue-6: #45AE88;
  /* Due and overdue keep amber to red: the CRM's own dark values. */
  --nb-due-1: #4A3B22; --nb-due-2: #6B5124; --nb-due-3: #8E5F27; --nb-due-4: #A9582E; --nb-due-5: #B9443A;
  --nb-pie-strong: #3FB58C; --nb-pie-soft: #A3DCC5;
  --nb-donut-1: #3FB58C; --nb-donut-2: #CFE9DE; --nb-donut-3: #0B7A58; --nb-donut-4: #74C6A6; --nb-donut-5: #9AA39E;
  --nb-donut-6: #A3DCC5; --nb-donut-7: #23936C; --nb-donut-8: #E7F4EE; --nb-donut-9: #6B746F; --nb-donut-10: #5B9E86;
  --nb-donut-muted: #262C29;
  --nb-report-accent-2: #A3DCC5; --nb-report-accent-3: #5B9E86; --nb-report-accent-4: #8CCDB2;
  --nb-lf-head-bg: rgba(63,181,140,.14); --nb-lf-head-line: rgba(63,181,140,.35);
  --nb-ach-icon: #3FB58C; --nb-ach-accent: #3FB58C; --nb-ach-neutral: #9AA39E;
}
```

**Words on a coloured shape:** white on `#0B7A58` and darker. `#0C0F0E` on anything lighter, from `#23936C` up.

The chart colours in 8.2 and 8.3 are a **first proposal**. The owner has not seen them yet.

### 8.4 Steps on the day

1. **Draw first.** Put Leads, one lead, and the Dashboard on the canvas at night. Get the owner's yes, chart colours included.
2. **Split the brand green.** The CRM uses `--nb-brand` and `--color-primary` for both words and filled buttons. Find every place that uses them as a fill with white words and give it `var(--nm-fill, <the name it uses now>)`. Without this, white words sit on light green.
3. **Add the two colour blocks** from 8.2 and 8.3, and add `--nm-fill: #0B7A58` to the first one.
4. **Replace the white rules.** The green block in `tokens.module.css` forces white inputs, white lists and a day backdrop with `!important`. Each needs a night copy: input `#161A18`, words `#F2F5F3`, line `#262C29`, `color-scheme: dark`, backdrop `rgba(0,0,0,.6)`.
5. **Page background.** `html.crmCanvasGreen` is `#F8FCFA`. At night it is `#000000`, with the scroll bar `#262C29`.
6. **Fixed colours.** Most are in the Dashboard. Leads, Analytics and the shared parts have some. The Dashboard's count boxes (`.kpi`) are fixed to white.
7. **Turn on the switch.** Add `/sales-crm` to `hasNightColours`. The CRM then follows the same Day / Night choice as Apex. Do not bring back the CRM's own day and night button.
8. **Check every CRM page** in Day and Night, as in section 7. The blue theme must not change.

---

## 9. Checklist

- [ ] The page is `#000000`. Boxes are `#0E1110` with a `#262C29` line and no shadow.
- [ ] No white box is left, except the header's main button, the logo tile and the signing box.
- [ ] No white words on `#3FB58C`.
- [ ] Every text is easy to read: contrast 4.5 or more for words, 3 or more for icons and chart shapes.
- [ ] Every status has its word beside the colour.
- [ ] Pop-ups, lists, hover text, scroll bars, loading, empty and error views are dark too.
- [ ] Day looks exactly as before, in green and in blue.
- [ ] The owner said yes on the canvas before it was built.
