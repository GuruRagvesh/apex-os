# Apex OS · HR Management · Design Guide

Version 1.1 · 26 Nov 2026 (adds responsive rules) · Owner: Guru (TechnoEdge)

Applies to every report inside the **HR Management** dashboard. The **People** report is the approved reference; Attendance and Assets must follow the same rules.

---

## 1. Structure

| Level | Name | Notes |
|---|---|---|
| Dashboard (sidebar item) | **HR Management** | One sidebar entry. HR and admins only. |
| Report (tab) | **People** | Who works here, team make-up, movement, upcoming events. Approved. |
| Report (tab) | **Attendance** | Attendance **and leave** together. There is no separate Leave tab. |
| Report (tab) | **Assets** | Company assets with people. |

Other dashboards in the sidebar (Work and Productivity, Team, Leadership, Data Health) use the same shell and rules.

## 2. Page anatomy (top to bottom)

1. **Green header (hero)** holds everything that controls or summarises the page:
    - Breadcrumb ("HR Management"), report title, and report tabs on the right.
    - **One filter row**: Dates button → Department → Employment type → Search → Reset (text link).
    - **KPI cards**: 4 per row, at most 2 rows (8 cards). Each card is its own white bordered card.
2. **Upcoming events · next 30 days** (People only): count chips + table, top 5 rows, "Show all" button.
3. **Sections** with a dark-green section title and a short grey subtitle (e.g. "Team make-up · As of 30 Nov 2026").
4. **Chart cards** in a 2-column grid (1.35 : 1 or 1 : 1), full width only for wide time charts.
5. **Detail table** (the list of people/records) with a toggle and CSV download, always last.
6. Footnote: data source and rules in one line.

## 3. Design tokens

### Colour

| Token | Hex | Use |
|---|---|---|
| Sidebar | `#000000` | Left navigation |
| Brand | `#0B7A58` | Active states, primary button, title bars |
| Accent | `#3FB58C` | Hover border, "today" dot |
| Hero gradient | `#070A09 → #053F30 (45%) → #0B7A58 (80%) → #3FB58C` at 105° | Header only |
| Series 1 | `#054A37` | Main series (Full time, Men, highlighted bar) |
| Series 2 | `#0F8A63` | Second series (Probation, Joined, department bars) |
| Series 3 | `#57C39B` | Third series (Intern, Women) |
| Series 4 | `#3A3F3C` | Fourth series (Notice, Left) |
| Series 5 | `#A9DCC6` | Soft bars (non-highlighted columns) |
| Series 6 | `#D4D9D6` | Non-binary / other |
| Page | `#F6F7F3` | Page background |
| Card | `#FFFFFF` | Cards |
| Card header band | `#F1F7F4` | Top band of every card |
| Border | `#D3E3DB` | Card, KPI, table borders |
| Text | `#0C0F0E` | All values and main text |
| Muted text | `#3E4541` | Labels, sub-lines (never lighter) |
| Faint text | `#565E5A` | Axis ticks, footnotes (minimum) |
| Alert | `#D93F44` / soft `#FDEEEE` | Needs-attention only |

Rules:
- **Red is reserved** for "needs attention" (alert KPI, Needs-action events, serving notice dot). Never a chart series.
- **No amber/yellow** anywhere.
- Heat maps use **one hue light → dark**: `#F1F4F2, #BFE2D2, #3FB58C, #0B7A58, #054A37`.
- The green series colours are close in hue (the palette check flags them), so **every multi-series chart must have a legend and value labels**. Never rely on colour alone.

### Type (Inter)

| Element | Size / weight |
|---|---|
| Page title | 22px / 700 |
| Section title | 16px / 700, Series 1 colour |
| Card title | 14.5px / 700, Series 1 colour, 4px brand bar on the left |
| KPI value | 26px / 700, tabular numbers |
| KPI label | 12px / 600 muted |
| Body / table | 13.5px / 400 |
| Table header | 12px / 700 muted on `#F6F8F7` |
| Legend | 12px / 600 text colour |
| Axis / chart values | 11.5px / 12px 700 |
| Minimum anywhere | 11px (footnotes only) |

### Shape and depth

| Item | Value |
|---|---|
| Header radius | 18px |
| Card radius | 14px · KPI card 12px · controls 9px · chips/pills 999px |
| Card shadow | `0 2px 10px rgba(4,30,20,.07)` |
| KPI card shadow | `0 1px 2px rgba(0,0,0,.06)`, hover `0 6px 18px rgba(0,0,0,.18)` + lift 1px |
| Pop-up shadow | `0 24px 60px rgba(4,20,14,.32)` |
| Spacing | 4 · 8 · 10 · 14 · 16 · 18 · 22 · 26px |
| Grid gap | 14px between cards, 8px between KPI cards |

## 4. Components

### Filter row
- One row, inside the header, left aligned: **Dates · Department · Employment type · Search · Reset**.
- Controls are 36px high, translucent on the green (white 8%, border white 16%), white text.
- Filters change **every** KPI, chart and table on the page. Exception: Upcoming events always shows the next 30 days.

### Date picker (pop-up)
- The Dates button shows the preset and the range: "This financial year  Apr – Nov 2026".
- Click opens a white pop-up (fade + slight scale, 200ms):
  - Left: **Quick pick** list with a tick on the active one — This month, Last 3 months, Last 6 months, This financial year, Last financial year, All time, Custom.
  - Right: **From** and **To** boxes, a **year switcher** (‹ FY 2026–27 ›), a **4 × 3 month grid**. One click = single month; second click = range end. Future months disabled. Today's month has a small green dot.
  - Footer: "Apr – Nov 2026 · 8 months", **Cancel** and **Apply**. Nothing changes until Apply.
- Escape or clicking outside closes it.

### KPI card
- White card, 1px border `#D3E3DB`, radius 12, inside the header.
- Content: label (with ⓘ on hover) → value → one short context line with key numbers in bold.
- **All KPI cards in a row are the same height**; the last line (context line or legend) sits at the bottom so the cards line up. Gap between cards 8px, padding 12px 16px, no empty space added.
- The alert flag ("12 mo above 15%") sits **in the label row, right-aligned**, never floating over the value.
- Variants: **plain number**, **number + unit**, **split bar** (thin 8px bar, 2px gaps, legend below, parts add up to the total), **gender bar** (two percentages with woman/man icons, bar fills to the split), **alert** (red value, red border glow, small pulsing "12 mo above 15%" flag).
- Every card has a `data-tip` definition. Values count up (700ms) on load and when filters change.

### Card
- White, border, radius 14, soft shadow.
- **Header band** `#F1F7F4` with bottom border: title on the left (with brand bar and ⓘ), legend pill or note on the right.
- Legend pill: white, bordered, 10px colour squares, bold labels, top-right of the header.

### Tables
- Header row shaded, uppercase optional for event tables, numbers right-aligned, tabular figures.
- Row hover tint `#FAFBFA`. Zero shown as a light "0".
- Status shown as a coloured dot + text (Joined, Rejoined, Left, Serving notice).

### Upcoming events table
- Header: "Upcoming events · next 30 days" + "Click a count to show only those events".
- Chips with counts: Last working days, Probation ending, Internships / contracts ending, Joining, Birthdays, Work anniversaries, Holidays. Click to filter, click again to clear.
- Columns: Date · Event (pill) · Employee · Department · Detail.
- Pills: green-soft for most, **black** for Last working day, grey for Holiday.
- Shows the first **5** rows; "Show all N events" expands, "Show fewer" collapses. No inner scroll.

### Tooltip
- Dark (`#0C0F0E`), 8px radius, value first in bold, label after, short line key per series.
- Works on hover and keyboard focus. Tooltips add detail; they never hold information that is not also on screen or in the table.

### Buttons
- Primary: brand fill, white text. Secondary: white with border. Text link: Reset.
- Toggle (segmented): grey track, white active segment with shadow.

## 5. Chart rules

1. **Pick the form by the question**: comparison across departments → horizontal bars; change over months → columns around a centre line (joined up / left down); part of a whole → one split bar; when-is-it-high → heat map; single headline → KPI card, not a chart.
2. **One axis only.** Never two y-axes.
3. **Thin marks**: bars 14–20px thick, 4px rounded ends, **2px white gap** between stacked parts.
4. **Labels**: value at the end of each bar or inside if it fits; never a number on every gridline.
5. **Legend** in the card header for any chart with 2+ series; single-series charts need none.
6. **Colour follows the thing, not its rank** (Full time is always Series 1, Women always Series 3, Left always Series 4).
7. Gridlines very light; no chart borders; no 3D, no pie/donut for the main view.
8. **Small data, small chart**: a chart with fewer than ~10 values sits in a half-width card.
9. **Empty or missing**: show "—" or "No data for these dates"; never invent a value.
10. Hidden groups print "Hidden · fewer than 5 people" in place of the bar.

## 6. Motion

| Motion | Duration / easing |
|---|---|
| KPI count-up | 700ms ease-out cubic |
| Bars grow from baseline | 700–800ms `cubic-bezier(.2,.8,.2,1)`, 25–70ms stagger |
| Split / gender bar fill | 900–1100ms same easing |
| Pop-up open | 180–220ms fade + scale from 0.98 |
| Row filter / expand | 400ms fade |
| Card / KPI hover | 200ms lift 1px + stronger shadow |

All motion switches off when the computer is set to **reduce motion** (`prefers-reduced-motion`).

## 6a. Responsive layout

Every element must work from a phone (360px) to a large monitor (1920px). Nothing may cause sideways scrolling of the page; wide tables and the heat map scroll inside their own card.

| Screen width | Sidebar | Filters | KPI cards | Chart cards |
|---|---|---|---|---|
| 1600px and up | Full with labels | One row | 4 per row | 2 per row; page max width 1560px |
| 1201–1599px | Full with labels | One row | 4 per row | 2 per row |
| 1025–1200px | Full with labels | Row wraps; search takes the rest of the line | 4 per row | 2 per row |
| 721–1024px | Icon rail (64px), icons only | Dates · Department · Type, then Search on its own line | 2 per row | 1 per row |
| 481–720px | Top bar of icons, scrolls sideways | Dates full width; Department and Type side by side; Search full width | 2 per row | 1 per row |
| 480px and below | Top bar of icons | As above | 1 per row | 1 per row |

Rules:
- Charts take their width from the card and **redraw when the window is resized**, so text never shrinks below its set size.
- Bar-chart label column: 30% of the chart width, between 120px and 140px.
- Tables and the heat map keep a minimum width (640px / 760px) and scroll **inside the card** on small screens.
- The date pop-up becomes a full-width sheet on phones; quick picks turn into chips above the month grid.
- Tabs stretch to full width on phones. The preset name in the Dates button is hidden on phones; the range stays.
- Card headers wrap: the legend moves under the title when there is no room.
- Test every page at **1680, 1280, 1024, 820 and 390px** before release.

## 7. Readability (many users are older)

- No light grey text on white. Labels use `#3E4541`, ticks and footnotes at least `#565E5A`.
- Body text 13.5px, nothing below 11px.
- Every card has a clear title band; every chart has a legend or direct labels.
- Click targets at least 30px high; hover areas bigger than the mark.
- Visible focus on keyboard; Escape closes pop-ups.

## 8. Writing rules

- Plain, short Power-BI-style labels: "Headcount", "Net change", "Joined and left by month".
- Sentence case for titles. No jargon (say "Serving notice", not "NP").
- Dates: "28 Nov", "Apr – Nov 2026", "30 Nov 2026". Financial year April–March ("FY 2026–27"). Weeks Monday–Sunday, Asia/Kolkata.
- "—" when there is no value. Never invent numbers.
- Every rate shows its count ("14% · 5 left").

## 9. Data and privacy rules

- HR Management is visible to **HR and admins only** (role-based access).
- Gender and age groups **under 5 people are hidden**.
- Missing values count as **"Not recorded"**; they are never dropped silently.
- Birthdays show **day and month only**.
- A person is never deleted; leavers keep their record with a last working day.
- At about 40 people, monthly rates jump; use **last-12-months attrition** for alerts.

## 10. People report — approved content

### Filters
Dates (pop-up) · Department · Employment type (Full time, Probation, Intern, Serving notice) · Search employee · Reset.

### KPI cards (8)

| # | Card | Definition | Follows dates? |
|---|---|---|---|
| 1 | Headcount | Employees on the last day of the selected dates, interns included | Yes (as of end date) |
| 2 | Employment mix | Full time · Probation · Intern · Serving notice; parts add up to headcount (notice taken out of full time) | As of end date |
| 3 | Gender mix | % women / % men with icons; counts below incl. non-binary | As of end date |
| 4 | Attrition | Leavers in the dates ÷ average headcount. Flag when last 12 months > 15% (level to be confirmed) | Yes |
| 5 | Average tenure | Average years since each current person joined; median and longest below | As of end date |
| 6 | Average age | From date of birth; largest age group below | As of end date |
| 7 | New joiners | People with under 6 months' tenure, and % of headcount | As of end date |
| 8 | Net change | Joined minus left in the dates | Yes |

### Visuals

| Section | Visual | Answers |
|---|---|---|
| Top | Upcoming events · next 30 days | What is coming up that HR must act on or celebrate |
| Team make-up | Headcount by department (stacked by employment type) | Where our people are and on what terms |
| Team make-up | Age groups (Under 25, 25–34, 35–44, 45+) | How old the team is |
| Team make-up | Gender by department | Gender balance per team (hidden under 5) |
| Team make-up | Tenure and age by department (company average dashed) | Which teams are newer or more experienced |
| Movement | Joined and left by month | How the team changed month by month |
| Movement | Joined and left by department | Which teams are hiring or losing people |
| Movement | When people leave (year × month heat map, yearly attrition) | Which years and months see most exits |
| Detail | People list (Joined, left or leaving / Everyone, CSV) | The names behind the numbers |

### Data fields needed (lean — nothing extra for HR to maintain)
Employee ID · name · gender (Male / Female / Non-binary) · date of birth · department · employment type · start date · last working day · standard probation length (company setting) · internship/contract end date · holiday calendar. Department and employment-type history are needed for correct past months.

## 11. Do / Don't

| Do | Don't |
|---|---|
| Keep filters in one row inside the header | Put filters inside chart cards |
| 4 KPI cards per row, max 8 | Add a ninth KPI or squeeze 8 into one row |
| Use the card header band for every box | Leave a chart without a title or legend |
| Use half-width cards for small charts | Stretch 8 bars across the full page |
| Show counts with every rate | Show a % alone |
| Hide groups under 5 | Show "1 woman in Leadership" |
| Use red only for "needs attention" | Use red/amber as a chart colour |
| Dark, readable text | Light grey text on white |

## 12. Files in this pack

| Path | What it is |
|---|---|
| `Apex-HR-Design-Guide.pdf / .md` | This guide |
| `templates/hr-people-reference.html` | Approved People report (open in a browser; sample numbers) |
| `templates/hr-report-starter.html` | Blank starter with header, filters, date picker, KPI variants, card and table patterns — copy for Attendance and Assets |
| `css/apex-hr-dashboard.css` | All styles used by the pages |
| `assets/icons/*.svg` | Sidebar, filter, woman/man and utility icons (drawn in-house, free to use) |
| `screenshots/` | People report (desktop, tablet, mobile), date picker open, starter template |
| `theme/apex-emerald/` | Original Emerald theme package (tokens.json, theme CSS, style guide). This guide's values win where they differ. |
