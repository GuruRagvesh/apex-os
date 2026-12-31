# Workforce Calendar — overview

The `/calendar` page (menu: Operations › Calendar). It shows planned tickets, due dates and approved leave together, in day and
night colours. Design: Apex OS canvas page 39, boards 39 to 47 (owner, 30 Dec 2026).

Calendar is its own module (decision **D11**): it reads tickets (`operations/tickets`) and leave (`workforce/leave`) through their
published APIs and owns neither. It changes nothing; an item opens its ticket or the Leave page.

| File | Contents |
| --- | --- |
| `frontend/screens/CalendarScreen.tsx` | The page: header, Month, Week, List, and the phone layout |
| `frontend/screens/calendar.module.css` | Its styles, through theme variables only |
| `frontend/calendar-model.ts` | Days (company time), items, bar and hour layout, which view opens for picked dates |
| `frontend/__tests__/calendar.test.tsx` | Tests for both |

## How it works

- **Dates:** the button between the arrows is the shared `CreatedRangeFilter` (Tickets uses it too), with `weeks` and `allowFuture`.
  A whole month opens Month, a whole Sunday to Saturday week opens Week, any other days open List. Month and Week grey the other days.
  The arrows and Today drop picked days. The view and dates are kept in the address, so Back from a ticket returns to them.
- **Loading:** `GET /tickets` and `GET /leave` take `calendarRange=yyyy-MM-dd..yyyy-MM-dd`; every page of the answer is loaded.
  Who may see what is decided by those two endpoints, as before.
- **Due dates** show until the ticket is Done or Closed.
- **Phone** (under 640 px): days with dots, then the chosen day's items.

The grids are drawn here. FullCalendar was replaced because it misplaces items when the app is shown at 90%.

## Public API

`@apex/workforce-calendar` exports `CalendarScreen`.
