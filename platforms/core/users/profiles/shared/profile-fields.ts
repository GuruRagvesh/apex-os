/**
 * Employee profile — the parts that are decidable without React.
 *
 * Dependency-free on purpose: the frontend has no test runner, so this is
 * exercised from the backend suite. The React shell keeps only rendering.
 *
 * TWO DISTINCT EDITS, ROUTINELY CONFUSED
 *
 * The server already separates them and has for a long time:
 *
 *   PUT   /users/:id           name, roleId, departmentId, isActive, isHR
 *                              -- WHO SOMEBODY IS TO THE SYSTEM
 *   PATCH /users/:id/profile   personal, employment, payroll fields
 *                              -- WHAT WE KNOW ABOUT THE PERSON
 *
 * Only the second is "editing an employee". The first decides whose leave this
 * person may approve and whether they can reach company-wide attendance, and a
 * pencil icon on a user row labelled "Edit user" that quietly opens the first
 * is the entire complaint this module exists to answer.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Dates
// ─────────────────────────────────────────────────────────────────────────────

/**
 * An ISO instant as the value an <input type="date"> will actually display.
 *
 * THE BUG THIS FIXES. The profile API returns joiningDate as a full instant
 * ("2025-01-01T00:00:00.000Z"), the edit form seeded formData with a raw copy
 * of the profile, and a date input handed anything other than yyyy-MM-dd
 * renders EMPTY. So an HR user opening the employment tab saw a blank joining
 * date for somebody who has one -- which reads as data loss and invites them to
 * retype a date that was already correct.
 *
 * UTC, deliberately. These are calendar dates stored at midnight UTC; reading
 * them in local time would show 31 December for a 1 January joining date
 * anywhere behind UTC, and attendance eligibility keys off this value.
 */
export function toDateInputValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/** A stored date as something a person reads. Never a raw ISO instant. */
export function formatProfileDate(value: unknown): string {
  const iso = toDateInputValue(value);
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00.000Z`));
}

/** Fields the edit form must normalise before an <input type="date"> sees them. */
export const DATE_FIELDS = ['dateOfBirth', 'joiningDate', 'lastWorkingDate'] as const;

/**
 * The profile, ready to be edited.
 *
 * Everything is copied through unchanged except the date fields, which become
 * the only form a date input accepts. Seeding from a raw profile copy is what
 * produced the blank-date bug.
 */
export function seedEditForm(profile: Record<string, any> | null | undefined): Record<string, any> {
  if (!profile) return {};
  const form: Record<string, any> = { ...profile };
  for (const field of DATE_FIELDS) {
    if (field in form) form[field] = toDateInputValue(form[field]);
  }
  return form;
}

// ─────────────────────────────────────────────────────────────────────────────
// Employment status
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a blank last working date means, said out loud.
 *
 * Blank is the NORMAL state for everybody currently employed, so the screen
 * must not render it the way it renders a missing phone number. "Not set" next
 * to a leaving date reads as incomplete data somebody ought to go and fill in.
 */
export function describeLastWorkingDate(value: unknown): { text: string; isCurrent: boolean } {
  const iso = toDateInputValue(value);
  if (!iso) return { text: 'Currently employed', isCurrent: true };
  return { text: formatProfileDate(value), isCurrent: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// Authority
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fields a profile save must NEVER carry.
 *
 * The server allow-lists PROFILE_FIELDS and would drop these anyway. The point
 * of repeating it here is that the form seeds itself from the whole profile
 * object, so any of these arriving in formData would be sent on every save --
 * relying on the server to discard them is one refactor away from a profile
 * screen that can promote somebody.
 */
export const AUTHORITY_FIELDS = [
  'roleId',
  'role',
  'isHR',
  'isAttendanceDataOperator',
  'isActive',
  'departmentId',
  'email',
  'password',
] as const;

/** Strips authority out of a profile save. Returns what is safe to send. */
export function withoutAuthorityFields(form: Record<string, any>): Record<string, any> {
  const safe: Record<string, any> = {};
  for (const [key, value] of Object.entries(form)) {
    if ((AUTHORITY_FIELDS as readonly string[]).includes(key)) continue;
    safe[key] = value;
  }
  return safe;
}

/** True when a profile save would have carried an authority change. */
export function carriesAuthorityChange(form: Record<string, any>): boolean {
  return Object.keys(form).some((k) => (AUTHORITY_FIELDS as readonly string[]).includes(k));
}

// ─────────────────────────────────────────────────────────────────────────────
// Navigation
// ─────────────────────────────────────────────────────────────────────────────

export type UserRowAction = 'VIEW_PROFILE' | 'EDIT_PROFILE' | 'ROLE_AND_ACCESS';

export interface ActionDescriptor {
  action: UserRowAction;
  label: string;
  /** What it actually changes, for the tooltip. No euphemisms. */
  hint: string;
  href: string | null;
}

/**
 * The three things a user row can offer, named for what they do.
 *
 * ROLE_AND_ACCESS is deliberately not called "Edit". It changes role,
 * department and HR authority -- and calling that "Edit user" is what made
 * somebody click it expecting to fix a joining date.
 */
export function rowActions(userId: string): ActionDescriptor[] {
  return [
    {
      action: 'VIEW_PROFILE',
      label: 'View Profile',
      hint: 'Open this employee’s profile',
      href: `/users/${userId}/profile`,
    },
    {
      action: 'EDIT_PROFILE',
      label: 'Edit',
      hint: 'Edit employment and personal details',
      href: `/users/${userId}/profile?edit=1`,
    },
    {
      action: 'ROLE_AND_ACCESS',
      label: 'Role & access',
      hint: 'Change role, department or HR authority',
      href: null, // opens the authority dialog in place
    },
  ];
}

/** Should the profile screen open straight into edit mode? */
export function wantsEditMode(searchParam: string | null | undefined): boolean {
  return searchParam === '1' || searchParam === 'true';
}

// ─────────────────────────────────────────────────────────────────────────────
// Employment facts
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Employment facts. HR states them; the employee does not.
 *
 * These are NOT ordinary self-service profile fields, and the distinction is
 * about to matter a great deal more than it does today. Stage 3 makes them
 * authoritative inputs to attendance eligibility, leave accrual, financial-year
 * proration, and the suppression of absence before joining and after leaving.
 *
 * An employee who could move their own joining date could grant themselves a
 * year of casual leave accrual, and one who could clear their own last working
 * date could keep accruing after leaving. Neither is a hypothetical once the
 * dates drive the evaluator.
 *
 * The server already enforces this: updateProfile() builds the self branch from
 * PERSONAL_EDITABLE_BY_SELF, which contains neither field, so a crafted request
 * carrying them is simply never copied into the update. This list exists so the
 * SCREEN agrees with the server rather than discovering the refusal by being
 * ignored.
 */
export const EMPLOYMENT_FACT_FIELDS = [
  'joiningDate',
  'lastWorkingDate',
] as const;

export function isEmploymentFact(field: string): boolean {
  return (EMPLOYMENT_FACT_FIELDS as readonly string[]).includes(field);
}

/**
 * May this viewer state employment facts about this person?
 *
 * Deliberately NOT `canEditAll || isOwnProfile`. Owning the profile is what
 * lets somebody correct their own phone number; it is not what lets them
 * decide when they joined the company.
 */
export function mayEditEmploymentFacts(canEditAll: boolean): boolean {
  return canEditAll;
}

/**
 * Which tab an edit deep-link should open.
 *
 * A self-editor sent to the employment tab lands on a section where every
 * field is read-only to them -- "edit mode" with nothing to edit, which reads
 * as broken. They go to the fields they can actually change.
 */
export function editLandingTab(canEditAll: boolean): 'employment' | 'personal' {
  return canEditAll ? 'employment' : 'personal';
}

/** Why the employment section is read-only, said plainly rather than implied. */
export const EMPLOYMENT_READ_ONLY_NOTE =
  'Employment details are maintained by HR. They determine attendance and leave ' +
  'entitlement, so they are not editable from your own profile. Contact HR if ' +
  'something here is wrong.';
