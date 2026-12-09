/**
 * HR Management -> Attendance: the numbers the owner still has to confirm, in
 * one place. Changing a value here changes every card, chart and flag that
 * uses it.
 */

/** Attendance target. Placeholder, TO CONFIRM (owner, 4 Dec 2026): the page marks it "to confirm". */
export const ATTENDANCE_TARGET_PCT = 90;

/** A request waiting longer than this many days is shown in red (design). */
export const WAITING_ALERT_DAYS = 3;

/** "People late 5+ in a month" and the red late-days cell in the monthly register (design). */
export const LATE_DAYS_FLAG = 5;

/** Short hours: a closed day under this many worked minutes when the day's shift sets none (shift default). */
export const DEFAULT_MINIMUM_WORKING_MINUTES = 540;

/** Over this many months the trend charts switch to quarters (design). */
export const QUARTERS_ABOVE_MONTHS = 15;

/** Gender groups with fewer people than this are hidden (owner rule, same as People). */
export const SMALL_GROUP_MIN = 5;

/** How many people each "Who stands out" list shows (design). */
export const LEADER_COUNT = 5;

/** How far back the monthly register may go (ten years of months, same as People). */
export const MAX_MONTHS = 120;

/**
 * Longest Analytics range. Owner decision 7 Dec 2026: 12 months, no cache. Each month
 * builds one monthly attendance report, so memory grows with people x months
 * (measured: about 1 MB per person for 12 months).
 */
export const ANALYTICS_MAX_MONTHS = 12;

/** How far back the monthly register can step (design: seven months back). */
export const MONTHLY_BACK_MONTHS = 7;

/** Analytics builds one monthly attendance report per month in range; this many at a time. */
export const REPORT_MONTHS_AT_ONCE = 3;
