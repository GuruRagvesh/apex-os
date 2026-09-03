/**
 * What HR may change, and what merely exists.
 *
 * A settings screen built by listing database columns becomes a dump of
 * whatever anybody ever added, including fields nothing reads. Editing one of
 * those is worse than not offering it: HR changes a value, saves successfully,
 * and nothing happens -- and they have no way to tell that from a bug.
 *
 * So classification is DATA, returned with the read model, and the frontend
 * renders a control only for HR_EDITABLE. A field's class is a claim about the
 * code, and the claims below were each checked against actual usage rather than
 * assumed from the name.
 */
export type FieldClass =
  /** Read by the evaluator, safe for HR to change through the policy lifecycle. */
  | 'HR_EDITABLE'
  /** Real and load-bearing, but not HR's to change. Shown, never editable. */
  | 'SYSTEM_PROTECTED'
  /** Computed from other facts. Displaying it is fine; editing is meaningless. */
  | 'DERIVED'
  /** Exists, is read, but is superseded by a better field. Shown for context. */
  | 'LEGACY_UNUSED'
  /** A column with no reader. Editing it would change NOTHING. Never a control. */
  | 'NOT_IMPLEMENTED';

export interface ClassifiedField {
  key: string;
  label: string;
  value: unknown;
  class: FieldClass;
  /** Why it is classified this way. Shown to HR for anything not editable. */
  note?: string;
  unit?: 'minutes' | 'time' | 'boolean' | 'text';
}

/**
 * The attendance policy fields, classified against real usage.
 *
 * faceCaptureRequired and locationCaptureRequired are the ones worth reading
 * twice. They are exactly the toggles an HR settings screen wants to offer --
 * "photo required", "GPS required" -- and NOTHING IN THE CODEBASE READS THEM.
 * The photo requirement is enforced at capture time and PHOTO_MISSING is
 * derived from the evidence row's own photoVerification, not from policy. A
 * control for these would be a switch wired to nothing.
 */
export const POLICY_FIELD_CLASSES: Record<string, { class: FieldClass; label: string; note?: string; unit?: ClassifiedField['unit'] }> = {
  minimumWorkingMinutes: {
    class: 'HR_EDITABLE', unit: 'minutes',
    label: 'Required presence',
  },
  minimumEffectiveWorkMinutes: {
    class: 'HR_EDITABLE', unit: 'minutes',
    label: 'Minimum effective work',
    note: 'Excludes break time. Leave empty to use required presence alone.',
  },
  permittedBreakMinutes: {
    class: 'HR_EDITABLE', unit: 'minutes',
    label: 'Permitted break',
  },
  lateExemptionEnabled: {
    class: 'HR_EDITABLE', unit: 'boolean',
    label: 'Late exemption for exempt categories',
  },
  regularizationEnabled: {
    class: 'HR_EDITABLE', unit: 'boolean',
    label: 'Employees may request corrections',
  },
  automaticHalfDayEnabled: {
    class: 'HR_EDITABLE', unit: 'boolean',
    label: 'Automatic half day',
  },
  afterPunchWindowAction: {
    class: 'HR_EDITABLE', unit: 'text',
    label: 'Arrival after the punch window',
  },
  insufficientHoursAction: {
    class: 'HR_EDITABLE', unit: 'text',
    label: 'Insufficient hours',
  },
  geoFenceEnabled: {
    class: 'HR_EDITABLE', unit: 'boolean',
    label: 'Geofence enforcement',
  },
  faceCaptureRequired: {
    class: 'NOT_IMPLEMENTED', unit: 'boolean',
    label: 'Photo required',
    note:
      'This column has no reader. The photo requirement is enforced when a punch is ' +
      'captured, and the PHOTO_MISSING flag comes from the evidence row rather than ' +
      'from policy. Changing this would have no effect.',
  },
  locationCaptureRequired: {
    class: 'NOT_IMPLEMENTED', unit: 'boolean',
    label: 'Location required',
    note:
      'This column has no reader. Location enforcement runs at capture time through ' +
      'the geofence settings. Changing this would have no effect.',
  },
  isActive: {
    class: 'LEGACY_UNUSED', unit: 'boolean',
    label: 'Active (legacy)',
    note: 'Superseded by the version status. A policy is active when its version is ACTIVE.',
  },
  financialYear: {
    class: 'DERIVED', unit: 'text',
    label: 'Financial year',
    note: 'Descriptive. Which policy governs a date is decided by the effective dates.',
  },
};

/** Shift timing. Separate model, same lifecycle. */
export const SHIFT_FIELD_CLASSES: Record<string, { class: FieldClass; label: string; note?: string; unit?: ClassifiedField['unit'] }> = {
  startTime: { class: 'HR_EDITABLE', unit: 'time', label: 'Shift start' },
  endTime: { class: 'HR_EDITABLE', unit: 'time', label: 'Shift end' },
  graceMinutes: { class: 'HR_EDITABLE', unit: 'minutes', label: 'Grace period' },
  minimumWorkingMinutes: { class: 'HR_EDITABLE', unit: 'minutes', label: 'Required presence for this shift' },
  category: { class: 'SYSTEM_PROTECTED', unit: 'text', label: 'Employee category', note: 'Assigned on the employee profile, not here.' },
  isActive: {
    class: 'LEGACY_UNUSED', unit: 'boolean', label: 'Active (legacy)',
    note: 'Superseded by the version status.',
  },
};

/**
 * Invariants, shown so HR can see them and see that they are not switches.
 *
 * These are not settings that happen to be off. They are properties the design
 * depends on, and a screen that rendered them as toggles would suggest
 * otherwise.
 */
export interface ProtectedInvariant {
  label: string;
  state: string;
  note: string;
}

export const SYSTEM_INVARIANTS: ProtectedInvariant[] = [
  {
    label: 'Official attendance timestamp',
    state: 'Server controlled',
    note: 'A device cannot assert when a punch happened.',
  },
  {
    label: 'Historical evidence',
    state: 'Never fabricated',
    note:
      'An imported day carries no location or photo. A day nobody captured has no capture ' +
      'evidence, and Apex OS will not invent any.',
  },
  {
    label: 'Attendance and Workday',
    state: 'Calculated separately',
    note: 'Attendance is not derived from the workday timer.',
  },
  {
    label: 'Finalized and sent months',
    state: 'Cannot be rewritten',
    note: 'A month delivered to Finance is settled. Corrections after that are refused.',
  },
  {
    label: 'Import approval',
    state: 'Maker and checker are different people',
    note: 'Whoever prepares an import cannot approve it, and cannot approve a batch containing their own day.',
  },
  {
    label: 'Finance delivery',
    state: 'No silent duplicate',
    note: 'A delivered month is never re-sent automatically, and an uncertain delivery stops for a human once the provider window expires.',
  },
];
