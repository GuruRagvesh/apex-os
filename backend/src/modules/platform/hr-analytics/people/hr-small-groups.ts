/**
 * The under-5 rule for personal facts (gender, tenure, age, attendance, leave),
 * owner, 28 Dec 2026. Counts, employment type, attrition and assets are not personal facts.
 *
 * A group whose figures may not show is never left on its own, because the total
 * minus the other groups would give it away:
 *  - if the hidden groups can show together, they become one "Other small ..." row;
 *  - if not, the next-smallest group is hidden with them.
 */
import { SMALL_GROUP_MIN } from './hr-people.constants';

export const OTHER_SMALL_KEY = 'other-small';

export interface ProtectedGroups<T> {
  shown: T[];
  /** Shown as one row together. */
  merged: T[];
  /** No figures. */
  hidden: T[];
}

/**
 * canShow: may these groups, taken together, show their figures?
 * isSafe: can the hidden groups' combined figures be worked out without harm? Default: canShow.
 */
export function protectGroups<T>(
  groups: T[],
  sizeOf: (group: T) => number,
  canShow: (together: T[]) => boolean,
  isSafe: (together: T[]) => boolean = canShow,
): ProtectedGroups<T> {
  const out = new Set(groups.filter((g) => !canShow([g])));
  const pick = (inside: boolean) => groups.filter((g) => out.has(g) === inside);
  if (out.size > 1 && canShow([...out])) return { shown: pick(false), merged: pick(true), hidden: [] };
  while (out.size > 0 && out.size < groups.length && !isSafe([...out])) {
    out.add(pick(false).reduce((a, b) => (sizeOf(b) <= sizeOf(a) ? b : a)));
  }
  return { shown: pick(false), merged: [], hidden: pick(true) };
}

/** Nobody, or enough people. */
export const enough = (n: number) => n === 0 || n >= SMALL_GROUP_MIN;
