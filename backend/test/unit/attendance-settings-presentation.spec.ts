import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  CAPTURE_CONCEPTS,
  CAPTURE_EXPLANATION,
  POLICY_STATUS,
  SETTINGS_SECTIONS,
  TREATMENT,
  describeSettingsError,
  formatDate,
  formatDuration,
  formatValue,
  renderableFields,
  treatmentFor,
  versionCaption,
  type ClassifiedField,
} from '../../../frontend/components/attendance/settings-presentation';
import {
  POLICY_FIELD_CLASSES,
  SHIFT_FIELD_CLASSES,
} from '../../src/modules/platform/attendance/settings/attendance-settings.types';

/**
 * How a classified field becomes something on screen.
 *
 * The point of this file is one distinction: a real control, a locked row and
 * an explanation are three different statements, and a disabled toggle makes
 * the wrong one.
 */

const field = (over: Partial<ClassifiedField> = {}): ClassifiedField => ({
  key: 'minimumWorkingMinutes',
  label: 'Required presence',
  value: 540,
  class: 'HR_EDITABLE',
  unit: 'minutes',
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('three states that must never look alike', () => {
  it('1. editable, protected and not-configurable are distinct treatments', () => {
    expect(treatmentFor('HR_EDITABLE')).toBe('EDITABLE');
    expect(treatmentFor('SYSTEM_PROTECTED')).toBe('PROTECTED');
    expect(treatmentFor('NOT_IMPLEMENTED')).toBe('NOT_CONFIGURABLE');

    const treatments = ['EDITABLE', 'PROTECTED', 'NOT_CONFIGURABLE'] as const;
    const badges = treatments.map((t) => TREATMENT[t].badge);
    expect(new Set(badges).size).toBe(3);
  });

  it('2. an editable field carries no badge, so it reads as a control', () => {
    expect(TREATMENT.EDITABLE.badge).toBeNull();
    expect(TREATMENT.EDITABLE.hint).toBeNull();
  });

  it('3. protected says it cannot be changed HERE, not that it is broken', () => {
    expect(TREATMENT.PROTECTED.badge).toMatch(/system protected/i);
    expect(TREATMENT.PROTECTED.hint).toMatch(/cannot be changed from attendance settings/i);
  });

  it('4. not-configurable says no control exists, not that permission is missing', () => {
    // THE DISTINCTION THAT MATTERS. A greyed-out toggle reads as "you lack
    // permission for this real setting", which is a different and false claim:
    // these fields control nothing at all today.
    expect(TREATMENT.NOT_CONFIGURABLE.badge).toMatch(/not configurable yet/i);
    expect(TREATMENT.NOT_CONFIGURABLE.hint).toMatch(/no policy control is connected/i);
    expect(TREATMENT.NOT_CONFIGURABLE.hint).not.toMatch(/permission|access|allowed/i);
  });

  it('5. legacy debris is hidden outright rather than explained', () => {
    // A column superseded by a better one is not a setting, and showing it
    // invites HR to reason about something the system ignores.
    expect(treatmentFor('LEGACY_UNUSED')).toBe('HIDDEN');
    const shown = renderableFields([
      field(),
      field({ key: 'isActive', class: 'LEGACY_UNUSED', unit: 'boolean', value: true }),
    ]);
    expect(shown.map((f) => f.key)).toEqual(['minimumWorkingMinutes']);
  });

  it('6. an unrecognised class fails towards read-only', () => {
    // Safe direction for a screen that configures payroll inputs.
    expect(treatmentFor('SOMETHING_NEW' as any)).toBe('INFORMATIONAL');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the dead capture columns', () => {
  it('7. are classified NOT_IMPLEMENTED by the server', () => {
    expect(POLICY_FIELD_CLASSES.faceCaptureRequired.class).toBe('NOT_IMPLEMENTED');
    expect(POLICY_FIELD_CLASSES.locationCaptureRequired.class).toBe('NOT_IMPLEMENTED');
  });

  it('8. therefore never become a control, disabled or otherwise', () => {
    const rendered = renderableFields([
      field({ key: 'faceCaptureRequired', class: 'NOT_IMPLEMENTED', unit: 'boolean', value: true }),
    ]);
    expect(rendered[0].treatment).toBe('NOT_CONFIGURABLE');
    expect(rendered[0].treatment).not.toBe('EDITABLE');
    expect(rendered[0].treatment).not.toBe('PROTECTED');
  });

  it('9. HR reads business concepts, never the column names', () => {
    // A field name on screen invites somebody to believe changing it would do
    // something. Implementation debris stays off the page.
    const rendered = JSON.stringify(CAPTURE_CONCEPTS) + CAPTURE_EXPLANATION;
    expect(rendered).not.toContain('faceCaptureRequired');
    expect(rendered).not.toContain('locationCaptureRequired');
    expect(rendered).not.toContain('AttendancePolicy.');
    expect(rendered).toMatch(/photo evidence/i);
    expect(rendered).toMatch(/location/i);
  });

  it('10. photo and location are described differently, because they differ', () => {
    // Photo evidence IS enforced, just not by policy. Location as a policy
    // concept is connected to nothing. Flattening them would misdescribe one.
    const photo = CAPTURE_CONCEPTS.find((c) => /photo/i.test(c.label))!;
    const location = CAPTURE_CONCEPTS.find((c) => /location/i.test(c.label))!;

    expect(photo.status).toMatch(/system managed/i);
    expect(photo.explanation).toMatch(/enforced by the attendance capture workflow/i);

    expect(location.status).toMatch(/not configurable/i);
    expect(location.explanation).toMatch(/not currently controlled by attendance policy/i);
    // And it points at the control that IS real.
    expect(location.explanation).toMatch(/geofence/i);
  });

  it('11. neither claims to affect production today', () => {
    for (const c of CAPTURE_CONCEPTS) {
      expect(c.treatment).toBe('NOT_CONFIGURABLE');
      expect(c.explanation).not.toMatch(/you can (change|configure|set)/i);
    }
    expect(CAPTURE_EXPLANATION).toMatch(/will become configurable once/i);
  });

  it('12. geofencing stays editable, because it is genuinely read', () => {
    expect(POLICY_FIELD_CLASSES.geoFenceEnabled.class).toBe('HR_EDITABLE');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the settings console covers the policy it governs', () => {
  it('5b. every section management asked for has a home', () => {
    const keys = SETTINGS_SECTIONS.map((s) => s.key);
    for (const key of ['OVERVIEW', 'HOURS', 'POLICY', 'HALF_DAY', 'LEAVE',
      'COMP_OFF', 'REMINDERS', 'CORRECTIONS', 'FINANCE', 'ACCESS']) {
      expect(keys).toContain(key);
    }
  });

  it('5c. the labels are what HR would call them', () => {
    const byKey = Object.fromEntries(SETTINGS_SECTIONS.map((s) => [s.key, s.label]));
    expect(byKey.HOURS).toBe('Working Hours');
    expect(byKey.POLICY).toBe('Attendance Rules');
    expect(byKey.HALF_DAY).toBe('Half-Day Rules');
    expect(byKey.LEAVE).toBe('Leave & Accrual');
    // No section is named after a table or a column.
    for (const s of SETTINGS_SECTIONS) {
      expect(s.label).not.toMatch(/_|Policy Version|Units$/);
    }
  });

  it('5d. Punch & Capture survives rather than being dropped', () => {
    // It was not on the latest list, and removing a working section because a
    // brief did not repeat it would delete functionality nobody asked to lose.
    expect(SETTINGS_SECTIONS.map((s) => s.key)).toContain('CAPTURE');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('values are rendered for people', () => {
  it('13. minutes become hours and minutes', () => {
    expect(formatDuration(540)).toBe('9h');
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(570)).toBe('9h 30m');
    expect(formatDuration(null)).toBe('—');
  });

  it('13b. a minutes field is formatted THROUGH formatValue, not just formatDuration', () => {
    // The gap a mutation found: formatDuration was tested directly, so removing
    // the minutes branch from formatValue changed nothing any test looked at --
    // and 540 would have appeared on screen where "9h" belongs.
    expect(formatValue(field({ unit: 'minutes', value: 540 }))).toBe('9h');
    expect(formatValue(field({ unit: 'minutes', value: 570 }))).toBe('9h 30m');
    expect(formatValue(field({ unit: 'minutes', value: 540 }))).not.toBe('540');
  });

  it('14. booleans read as on and off, not true and false', () => {
    expect(formatValue(field({ unit: 'boolean', value: true }))).toBe('On');
    expect(formatValue(field({ unit: 'boolean', value: false }))).toBe('Off');
  });

  it('15. no raw enum reaches the screen', () => {
    expect(formatValue(field({ unit: 'text', value: 'REQUIRE_REVIEW' }))).toBe('Require review');
    expect(formatValue(field({ unit: 'text', value: 'REQUIRE_REVIEW' }))).not.toContain('_');
  });

  it('16. an absent value is a dash, never zero', () => {
    expect(formatValue(field({ value: null }))).toBe('—');
    expect(formatValue(field({ value: undefined }))).toBe('—');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not a date')).toBe('—');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a policy version says when it governs', () => {
  const v = (over: any = {}) => ({
    id: 'p1', version: 3, status: 'ACTIVE',
    effectiveFrom: '2026-04-01T00:00:00.000Z', effectiveTo: null, ...over,
  });

  it('17. active says since when', () => {
    expect(versionCaption(v())).toMatch(/in effect since 01 Apr 2026/i);
  });

  it('18. approved says when it WILL take effect', () => {
    // Different fact from "in effect", and HR is entitled to see which.
    const caption = versionCaption(v({ status: 'APPROVED', effectiveFrom: '2026-10-01T00:00:00.000Z' }));
    expect(caption).toMatch(/takes effect 01 Oct 2026/i);
    expect(caption).not.toMatch(/in effect since/i);
  });

  it('19. superseded says what it governed, and until when', () => {
    const caption = versionCaption(
      v({ status: 'SUPERSEDED', effectiveTo: '2026-09-30T00:00:00.000Z' }),
    );
    // Sept vs Sep is ICU's call and varies by version; the shape is what matters.
    expect(caption).toMatch(/governed 01 Apr 2026 to 30 Sept? 2026/i);
  });

  it('20. every status has words', () => {
    for (const s of ['DRAFT', 'APPROVED', 'ACTIVE', 'SUPERSEDED']) {
      expect(POLICY_STATUS[s]).toBeDefined();
      expect(POLICY_STATUS[s].label).not.toContain('_');
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the screen and the server agree', () => {
  it('21. every server field class has a treatment', () => {
    // If the server gains a class this file does not know, the default is
    // read-only -- but the mapping should be deliberate, not accidental.
    const classes = new Set([
      ...Object.values(POLICY_FIELD_CLASSES).map((f) => f.class),
      ...Object.values(SHIFT_FIELD_CLASSES).map((f) => f.class),
    ]);
    for (const c of classes) {
      const t = treatmentFor(c as any);
      expect(['EDITABLE', 'PROTECTED', 'NOT_CONFIGURABLE', 'INFORMATIONAL', 'HIDDEN']).toContain(t);
    }
  });

  it('22. the sections match what this slice actually builds', () => {
    // This list grew when the policy control plane landed. What has NOT changed
    // is the rule underneath it: a section exists only where there is something
    // real to show.
    const keys = SETTINGS_SECTIONS.map((s) => s.key);
    expect(keys).toContain('POLICY');
    expect(keys).toContain('HOURS');

    // Still no notifications section. Reminders DESCRIBE a domain that exists;
    // attendance-event notifications would be toggles for events that never
    // fire, which is a lie with a checkbox.
    expect(keys).not.toContain('NOTIFICATIONS');
  });

  it('23. the settings screen never writes policy or role', () => {
    const source = readFileSync(
      resolve(__dirname, '../../../frontend/components/attendance/AttendanceSettings.tsx'),
      'utf8',
    );
    // Policy mutation is a later slice; a control that could not save would be
    // its own kind of lie.
    expect(source).not.toContain('activatePolicy');
    expect(source).not.toContain('createNextVersion');
    // And nothing here can touch identity.
    expect(source).not.toContain('isHR:');
    expect(source).not.toContain('roleId');
  });

  it('24. Finance recipients are written to the payroll endpoint, not a settings one', () => {
    const api = readFileSync(
      resolve(__dirname, '../../../frontend/components/attendance/settings-api.ts'),
      'utf8',
    );
    expect(api).toContain("api.post('/attendance/payroll/recipient'");
    // No second writer for one value.
    expect(api).not.toMatch(/settings\/[a-z-]*recipient/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('errors', () => {
  const err = (status: number, message?: string) => ({
    response: { status, data: message ? { message } : undefined },
  });

  it('25. a 403 explains who owns settings', () => {
    expect(describeSettingsError(err(403))).toMatch(/hr and administrators/i);
  });

  it("26. the server's own message wins", () => {
    expect(describeSettingsError(err(403, 'Custom refusal.'))).toBe('Custom refusal.');
  });

  it('27. a server error promises nothing changed', () => {
    expect(describeSettingsError(err(500))).toMatch(/nothing was changed/i);
    expect(describeSettingsError(null)).toMatch(/something went wrong/i);
  });
});
