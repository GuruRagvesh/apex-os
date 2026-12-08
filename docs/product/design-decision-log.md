# Apex design decision log

Settled design decisions. Later work builds on these instead of reopening them. Newest last.

| # | Date | Decision | Reason |
|---|------|----------|--------|
| 1 | 2026-11-19 | Every button is blue: filled for actions, blue outline for Cancel and secondary. | Consistent, recognisable actions. |
| 2 | 2026-11-18 | Minimal UI copy: no helper text under every title, field or step. A hint only where people would otherwise make a mistake. | Screens looked crowded and machine-written. |
| 3 | 2026-11-20 | Nine colours only (table below). Every other colour in the code is to be replaced. | The audit found 758 hex colours and 17 different "brand" blues. |
| 4 | 2026-11-20 | Dark mode: black background, all main text white. | Owner's choice. Light-blue or grey main text in dark mode is not wanted. |
| 5 | 2026-11-20 | Links such as "View history" are grey and underlined, not blue. | Blue is kept for buttons and selection. |
| 6 | 2026-11-20 | Font stays Hyperlegible Sans. Five sizes only: 28 / 20 / 16 / 14 / 12px. | The audit found 46 font sizes, 52% of them below 12px. |

## Colours (decision 3)

| Colour | Hex | Light mode | Dark mode |
|---|---|---|---|
| Mid blue | `#18468B` | Selected sidebar item, active tab underline | Buttons, Cancel border, active tab underline |
| Deep blue | `#03276B` | Buttons, Cancel outline | Button hover, selected sidebar item |
| Ink navy | `#000B2B` | Sidebar, page and section titles, button hover | Sidebar |
| Wash blue | `#F0F7FF` | Page background | — |
| White | `#FFFFFF` | Cards, text on buttons | All main text |
| Black | `#000000` | — | Page and card background |
| Light grey | `#E3E7EE` | Borders, dividers | 12px small print only |
| Mid grey | `#646C7C` | Labels, dates, grey links | — |
| Dark grey | `#2A303B` | Body text | Borders, dividers |

The three blues come from the TechnoEdge logo. Ink navy replaces today's sidebar colour `#0B1220`. Mid grey is `#646C7C` rather than `#6B7383` because it must pass 4.5:1 contrast on the wash-blue background.

## Type sizes (decision 6)

| Size | Weight | Used for |
|---|---|---|
| 28px | Bold | Page title, KPI numbers |
| 20px | Bold | Section title |
| 16px | Medium | Card title, longer reading text |
| 14px | Regular | Body, tables, buttons, inputs |
| 12px | Medium | Badges, dates, table headers (smallest allowed) |

## Still open

- Status colours (success, warning, danger, information).
- The three section types: how much colour, text and density each may carry.
- Global template: app shell, page header, section, card, table, form, buttons, pop-ups.
- DESIGN.md and the lint gate.
