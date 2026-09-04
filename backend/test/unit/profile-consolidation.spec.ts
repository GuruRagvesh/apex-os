import {
  AUTHORITY_FIELDS,
  DATE_FIELDS,
  EMPLOYMENT_FACT_FIELDS,
  EMPLOYMENT_READ_ONLY_NOTE,
  editLandingTab,
  isEmploymentFact,
  mayEditEmploymentFacts,
  carriesAuthorityChange,
  describeLastWorkingDate,
  formatProfileDate,
  rowActions,
  seedEditForm,
  toDateInputValue,
  wantsEditMode,
  withoutAuthorityFields,
} from '../../../platforms/core/users/profiles/shared/profile-fields';

/**
 * Employee profile consolidation.
 *
 * The complaint was that the pencil "does not work". It did work -- it just
 * wrote something other than what its label promised, and the screen it was
 * confused with rendered a blank joining date for people who had one. Both are
 * decidable without React, so both are tested here.
 */

// ════════════════════════════════════════════════════════════════════════════
describe('a date input shows the date it was given', () => {
  it('1. AN ISO INSTANT BECOMES THE ONLY FORM A DATE INPUT ACCEPTS', () => {
    // THE BUG. The API returns a full instant; <input type="date"> renders
    // anything but yyyy-MM-dd as EMPTY. HR saw a blank joining date for
    // somebody who had one, which reads as data loss.
    expect(toDateInputValue('2025-01-01T00:00:00.000Z')).toBe('2025-01-01');
    expect(toDateInputValue(new Date('2025-06-15T00:00:00.000Z'))).toBe('2025-06-15');
  });

  it('2. an already-correct value is left alone', () => {
    expect(toDateInputValue('2025-01-01')).toBe('2025-01-01');
  });

  it('3. READ IN UTC, NEVER LOCAL TIME', () => {
    // These are calendar dates stored at midnight UTC, and attendance
    // eligibility keys off this exact value.
    //
    // THE INSTANTS MATTER. Midnight-UTC reads the same locally from any zone
    // AHEAD of UTC, so on this IST runner an earlier version of this test
    // passed just as happily against getFullYear() -- it proved nothing and a
    // mutation swapping the UTC getters survived it.
    //
    // A late-in-the-UTC-day instant differs for every zone ahead of UTC, and an
    // early one differs for every zone behind it. Between them the assertion
    // bites wherever this suite runs, and matches what a browser in Chicago
    // would otherwise render for an employee's joining date.
    expect(toDateInputValue('2025-01-01T23:30:00.000Z')).toBe('2025-01-01');
    expect(toDateInputValue('2025-01-01T00:30:00.000Z')).toBe('2025-01-01');
    expect(toDateInputValue('2026-03-01T00:00:00.000Z')).toBe('2026-03-01');
  });

  it('4. absent and unparseable both become empty, never "Invalid Date"', () => {
    for (const v of [null, undefined, '', 'not a date', {}]) {
      expect(toDateInputValue(v)).toBe('');
    }
  });

  it('5. seeding copies everything and normalises only the dates', () => {
    const profile = {
      name: 'Asha',
      designation: 'Engineer',
      joiningDate: '2025-01-01T00:00:00.000Z',
      lastWorkingDate: null,
      dateOfBirth: '1996-04-12T00:00:00.000Z',
    };
    const form = seedEditForm(profile);
    expect(form.name).toBe('Asha');
    expect(form.designation).toBe('Engineer');
    expect(form.joiningDate).toBe('2025-01-01');
    expect(form.dateOfBirth).toBe('1996-04-12');
    expect(form.lastWorkingDate).toBe('');
  });

  it('6. a raw spread would NOT have produced that', () => {
    // Guards the actual regression: { ...profile } is what shipped, and it is
    // exactly what makes the input blank.
    const profile = { joiningDate: '2025-01-01T00:00:00.000Z' };
    expect({ ...profile }.joiningDate).not.toBe('2025-01-01');
    expect(seedEditForm(profile).joiningDate).toBe('2025-01-01');
  });

  it('7. seeding an absent profile is empty, not a crash', () => {
    expect(seedEditForm(null)).toEqual({});
    expect(seedEditForm(undefined)).toEqual({});
  });

  it('8. every date field the server normalises is normalised here too', () => {
    // If the server grows a date field and this list does not, the new one
    // silently renders blank.
    expect([...DATE_FIELDS].sort()).toEqual(
      ['dateOfBirth', 'joiningDate', 'lastWorkingDate'].sort(),
    );
  });

  it('9. dates are displayed for people, never as raw instants', () => {
    expect(formatProfileDate('2025-01-01T00:00:00.000Z')).toBe('01 Jan 2025');
    expect(formatProfileDate(null)).toBe('');
    expect(formatProfileDate('2025-01-01T00:00:00.000Z')).not.toContain('T00:00');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a blank leaving date is not missing data', () => {
  it('10. BLANK MEANS CURRENTLY EMPLOYED, AND SAYS SO', () => {
    // "Not set" beside a leaving date reads as incomplete data somebody ought
    // to go and fill in. For everybody currently employed it is the normal and
    // correct state.
    const d = describeLastWorkingDate(null);
    expect(d.isCurrent).toBe(true);
    expect(d.text).toBe('Currently employed');
    expect(d.text).not.toMatch(/not set|missing|unknown|—/i);
  });

  it('11. a real leaving date is shown as a date', () => {
    const d = describeLastWorkingDate('2026-03-31T00:00:00.000Z');
    expect(d.isCurrent).toBe(false);
    expect(d.text).toBe('31 Mar 2026');
  });

  it('12. an empty string is treated as blank, not as a date', () => {
    expect(describeLastWorkingDate('').isCurrent).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a profile save cannot change authority', () => {
  const form = () => ({
    name: 'Asha',
    designation: 'Engineer',
    joiningDate: '2025-01-01',
    roleId: 'role-admin',
    isHR: true,
    isAttendanceDataOperator: true,
    isActive: false,
    departmentId: 'dept-1',
    email: 'new@example.com',
  });

  it('13. EVERY AUTHORITY FIELD IS STRIPPED BEFORE SENDING', () => {
    // The form seeds from the WHOLE profile object, so roleId and isHR sit in
    // formData on every save. The server allow-lists them away today, but
    // relying on that is one refactor from a profile screen that can promote
    // somebody.
    //
    // NAMED LITERALLY, not by iterating AUTHORITY_FIELDS. Looping the exported
    // list means the test agrees with whatever that list happens to say: a
    // mutation renaming 'roleId' to something the form never contains passed
    // this test while role changes sailed through. The point is these SPECIFIC
    // fields, so they are spelled out.
    const safe = withoutAuthorityFields(form());
    expect(safe).not.toHaveProperty('roleId');
    expect(safe).not.toHaveProperty('isHR');
    expect(safe).not.toHaveProperty('isAttendanceDataOperator');
    expect(safe).not.toHaveProperty('isActive');
    expect(safe).not.toHaveProperty('departmentId');
    expect(safe).not.toHaveProperty('email');
  });

  it('13b. and the exported list still declares every one of them', () => {
    // Separate assertion, separate failure. This one may reference the list,
    // because it is the thing being checked rather than the oracle.
    for (const field of ['roleId', 'isHR', 'isAttendanceDataOperator', 'isActive', 'departmentId', 'email']) {
      expect(AUTHORITY_FIELDS as readonly string[]).toContain(field);
    }
  });

  it('14. the profile fields survive intact', () => {
    const safe = withoutAuthorityFields(form());
    expect(safe.name).toBe('Asha');
    expect(safe.designation).toBe('Engineer');
    expect(safe.joiningDate).toBe('2025-01-01');
  });

  it('15. lastWorkingDate is a PROFILE field, not an authority field', () => {
    // Deactivating somebody is an authority act; recording when they left is
    // an employment fact. Conflating them would make the leaving date
    // unwritable from the only screen that shows it.
    const safe = withoutAuthorityFields({ ...form(), lastWorkingDate: '2026-03-31' });
    expect(safe.lastWorkingDate).toBe('2026-03-31');
  });

  it('16. a clean form is passed through unchanged', () => {
    const clean = { name: 'Asha', phone: '123' };
    expect(withoutAuthorityFields(clean)).toEqual(clean);
    expect(carriesAuthorityChange(clean)).toBe(false);
  });

  it('17. a form carrying authority is detectable', () => {
    expect(carriesAuthorityChange(form())).toBe(true);
    expect(carriesAuthorityChange({ isHR: false })).toBe(true);
  });

  it('18. email is stripped, because identity has its own audited path', () => {
    expect(withoutAuthorityFields(form())).not.toHaveProperty('email');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the three row actions are named for what they do', () => {
  const actions = rowActions('u1');
  const by = (a: string) => actions.find((x) => x.action === a)!;

  it('19. View Profile opens ONE authoritative screen', () => {
    expect(by('VIEW_PROFILE').href).toBe('/users/u1/profile');
  });

  it('20. Edit opens that same screen, already editing', () => {
    // One authoritative profile, two ways in -- not two profile screens.
    expect(by('EDIT_PROFILE').href).toBe('/users/u1/profile?edit=1');
    expect(by('EDIT_PROFILE').href!.split('?')[0]).toBe(by('VIEW_PROFILE').href);
  });

  it('21. THE AUTHORITY ACTION IS NOT CALLED "EDIT"', () => {
    // The whole complaint. A pencil labelled "Edit user" that opens a role
    // dialog is what sent people there to fix a joining date.
    const auth = by('ROLE_AND_ACCESS');
    expect(auth.label).toBe('Role & access');
    expect(auth.label.toLowerCase()).not.toContain('edit');
    expect(auth.hint).toMatch(/role, department or HR authority/i);
  });

  it('22. and it says what it changes, without euphemism', () => {
    expect(by('ROLE_AND_ACCESS').hint).not.toMatch(/details|information|profile/i);
    expect(by('EDIT_PROFILE').hint).toMatch(/employment and personal details/i);
  });

  it('23. no two actions share a label', () => {
    const labels = actions.map((a) => a.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('employment facts are HR’s statement, not self-service', () => {
  it('26. OWNING A PROFILE DOES NOT GRANT EMPLOYMENT-DATE EDITING', () => {
    // The distinction C1.1 exists for. Owning the profile is what lets somebody
    // correct their own phone number; it is not what lets them decide when they
    // joined the company. Once Stage 3 reads these dates, an employee who could
    // move their own joining date could grant themselves a year of accrual.
    expect(mayEditEmploymentFacts(true)).toBe(true);
    expect(mayEditEmploymentFacts(false)).toBe(false);
  });

  it('27. both employment dates are classified as facts', () => {
    expect([...EMPLOYMENT_FACT_FIELDS].sort()).toEqual(['joiningDate', 'lastWorkingDate']);
    expect(isEmploymentFact('joiningDate')).toBe(true);
    expect(isEmploymentFact('lastWorkingDate')).toBe(true);
  });

  it('28. a genuine self-service field is NOT one', () => {
    // dateOfBirth is a date on the same screen and is legitimately editable by
    // its owner. Flattening the two would either lock somebody out of their own
    // birthday or open up their joining date.
    for (const field of ['dateOfBirth', 'phone', 'currentAddress', 'bloodGroup']) {
      expect(isEmploymentFact(field)).toBe(false);
    }
  });

  it('29. an edit deep-link lands a self-editor where they can actually edit', () => {
    // Sending an employee to the employment tab in "edit mode" puts them on a
    // section where every field is read-only to them, which reads as broken.
    expect(editLandingTab(true)).toBe('employment');
    expect(editLandingTab(false)).toBe('personal');
  });

  it('30. the read-only note explains, and does not claim a permission problem', () => {
    // Same rule as the attendance settings screen: an explanation, never a
    // disabled control implying the reader lacks a right they could be granted.
    expect(EMPLOYMENT_READ_ONLY_NOTE).toMatch(/maintained by HR/i);
    expect(EMPLOYMENT_READ_ONLY_NOTE).toMatch(/attendance and leave entitlement/i);
    expect(EMPLOYMENT_READ_ONLY_NOTE).toMatch(/contact HR/i);
    expect(EMPLOYMENT_READ_ONLY_NOTE).not.toMatch(/permission|not allowed|denied/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the edit deep link', () => {
  it('24. opens edit mode only on an explicit request', () => {
    expect(wantsEditMode('1')).toBe(true);
    expect(wantsEditMode('true')).toBe(true);
  });

  it('25. anything else is a plain view', () => {
    for (const v of [null, undefined, '', '0', 'false', 'yes']) {
      expect(wantsEditMode(v)).toBe(false);
    }
  });
});
