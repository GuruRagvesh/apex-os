/**
 * HR Management -> People: the numbers the owner still has to confirm, in one
 * place. Changing a value here changes every card and flag that uses it.
 */

/** Attrition flag: the last 12 months above this share. Placeholder, TO CONFIRM (owner, 4 Dec 2026). */
export const ATTRITION_FLAG_LEVEL = 0.15;

/**
 * Probation length in months. Placeholder, TO CONFIRM. Not used to work out a
 * probation end date: no probation start or end is stored, so probation end
 * shows "—" (Step 0 data gap). Sent to the page so the assumption is visible.
 */
export const PROBATION_LENGTH_MONTHS = 6;

/** "New joiners": current employees with under this many months of tenure (design). */
export const NEW_JOINER_MONTHS = 6;

/** Gender groups with fewer people than this are hidden (owner rule). */
export const SMALL_GROUP_MIN = 5;

/** How many days "Upcoming events" looks ahead (design: always the next 30 days). */
export const UPCOMING_DAYS = 30;

/** Over this many months the joined/left chart switches to quarters (design). */
export const QUARTERS_ABOVE_MONTHS = 15;

/** Most financial years shown in "When people leave". */
export const HEATMAP_MAX_YEARS = 5;

/** Most rows the "Everyone" list returns; search narrows it. The CSV has every row. */
export const EVERYONE_LIST_LIMIT = 200;

/** Ages are grouped like the design. */
export const AGE_GROUPS = [
  { key: 'under25', label: 'Under 25', min: 0, max: 24 },
  { key: '25to34', label: '25–34', min: 25, max: 34 },
  { key: '35to44', label: '35–44', min: 35, max: 44 },
  { key: '45plus', label: '45+', min: 45, max: 200 },
] as const;
