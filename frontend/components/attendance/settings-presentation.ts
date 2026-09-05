/**
 * Attendance Settings — how a classified field becomes something on screen.
 *
 * Dependency-free on purpose: the frontend has no test runner, so this is
 * exercised from the backend suite.
 *
 * THE DISTINCTION THIS FILE EXISTS FOR
 *
 * Three states that must never look alike:
 *
 *   EDITABLE          a real control. HR changes it and attendance changes.
 *   PROTECTED         locked. Real, load-bearing, and not HR's to change.
 *   NOT_CONFIGURABLE  the business concept exists; no policy control does.
 *
 * A DISABLED TOGGLE IS THE WRONG ANSWER FOR THE THIRD. A greyed-out switch
 * reads as "this is a real setting you lack permission for", which is a
 * different and false claim: those fields control nothing at all today.
 * Rendering them as information keeps the screen honest, keeps HR from hunting
 * for a permission they do not need, and leaves room to wire them properly.
 */

export type FieldClass =
  | 'HR_EDITABLE'
  | 'SYSTEM_PROTECTED'
  | 'DERIVED'
  | 'LEGACY_UNUSED'
  | 'NOT_IMPLEMENTED';

export type Treatment =
  /** A form control. */
  | 'EDITABLE'
  /** Shown with a lock. Real, and not changed from here. */
  | 'PROTECTED'
  /** Shown as an explanation. Never a control, never a disabled control. */
  | 'NOT_CONFIGURABLE'
  /** A fact worth showing, with no control implied. */
  | 'INFORMATIONAL'
  /** Implementation debris. HR should never see it. */
  | 'HIDDEN';

export function treatmentFor(fieldClass: FieldClass): Treatment {
  switch (fieldClass) {
    case 'HR_EDITABLE':
      return 'EDITABLE';
    case 'SYSTEM_PROTECTED':
      return 'PROTECTED';
    case 'NOT_IMPLEMENTED':
      return 'NOT_CONFIGURABLE';
    case 'DERIVED':
      return 'INFORMATIONAL';
    case 'LEGACY_UNUSED':
      // A column superseded by a better one is not a setting; showing it would
      // invite HR to reason about something the system ignores.
      return 'HIDDEN';
    default:
      // Anything unrecognised is shown, never edited. Failing towards
      // read-only is the safe direction for a screen that configures payroll
      // inputs.
      return 'INFORMATIONAL';
  }
}

export interface TreatmentStyle {
  badge: string | null;
  /** A short line under the badge, when one helps. */
  hint: string | null;
}

export const TREATMENT: Record<Treatment, TreatmentStyle> = {
  EDITABLE: { badge: null, hint: null },
  PROTECTED: {
    badge: 'System protected',
    hint: 'This cannot be changed from Attendance Settings.',
  },
  NOT_CONFIGURABLE: {
    badge: 'Not configurable yet',
    hint: 'The capability exists, but no policy control is connected to it.',
  },
  INFORMATIONAL: { badge: null, hint: null },
  HIDDEN: { badge: null, hint: null },
};

export interface ClassifiedField {
  key: string;
  label: string;
  value: unknown;
  class: FieldClass;
  note?: string;
  unit?: 'minutes' | 'time' | 'boolean' | 'text';
}

export interface RenderableField extends ClassifiedField {
  treatment: Treatment;
  display: string;
}

/** Minutes as something a person reads. 540 is not a useful thing to show. */
export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) return '—';
  const n = Number(minutes);
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** REQUIRE_REVIEW -> Send for review. Never a raw enum in front of a person. */
export function formatValue(field: ClassifiedField): string {
  const { value, unit } = field;
  if (value === null || value === undefined || value === '') return '—';
  if (unit === 'minutes') return formatDuration(value as number);
  if (unit === 'boolean') return value ? 'On' : 'Off';
  if (unit === 'text' && typeof value === 'string' && /^[A-Z_]+$/.test(value)) {
    return value
      .toLowerCase()
      .split('_')
      .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
      .join(' ');
  }
  return String(value);
}

/**
 * The fields worth putting on screen, in the order HR reads them.
 *
 * HIDDEN is dropped here rather than in the component, so no view can decide
 * to render implementation debris by being written slightly differently.
 */
export function renderableFields(fields: ClassifiedField[] = []): RenderableField[] {
  return fields
    .map((f) => ({ ...f, treatment: treatmentFor(f.class), display: formatValue(f) }))
    .filter((f) => f.treatment !== 'HIDDEN');
}

// ── Capture requirements ────────────────────────────────────────────────────

export interface CaptureConcept {
  label: string;
  status: string;
  explanation: string;
  treatment: Treatment;
}

/**
 * Capture requirements, described as business concepts.
 *
 * DELIBERATELY NOT DRIVEN OFF THE POLICY COLUMNS. HR should read about photo
 * evidence, not about `faceCaptureRequired` -- a field name is implementation
 * debris, and putting one on screen invites somebody to believe that changing
 * it would do something.
 *
 * Photo and location differ, and the wording says so rather than flattening
 * them: photo evidence IS enforced, just not by Attendance Policy, while
 * location capture as a policy concept is connected to nothing. Geofencing is
 * the separate, genuinely configurable control and lives with the policy
 * fields where it belongs.
 */
export const CAPTURE_CONCEPTS: CaptureConcept[] = [
  {
    label: 'Photo evidence',
    status: 'System managed',
    treatment: 'NOT_CONFIGURABLE',
    explanation:
      'Photo evidence is enforced by the attendance capture workflow when a punch is ' +
      'recorded. It is not currently configurable through Attendance Policy.',
  },
  {
    label: 'Location evidence',
    status: 'Not configurable yet',
    treatment: 'NOT_CONFIGURABLE',
    explanation:
      'Location capture behaviour is not currently controlled by Attendance Policy. ' +
      'Geofence enforcement is configurable separately, above.',
  },
];

export const CAPTURE_EXPLANATION =
  'Capture requirements are currently enforced by the attendance capture workflow rather ' +
  'than by Attendance Policy. These will become configurable once the policy fields are ' +
  'connected to the capture engine.';

// ── Sections ────────────────────────────────────────────────────────────────

export const SETTINGS_SECTIONS = [
  { key: 'OVERVIEW', label: 'Overview' },
  { key: 'HOURS', label: 'Working Hours' },
  { key: 'POLICY', label: 'Attendance Rules' },
  { key: 'HALF_DAY', label: 'Half-Day Rules' },
  { key: 'LEAVE', label: 'Leave & Accrual' },
  { key: 'COMP_OFF', label: 'Comp Off' },
  { key: 'REMINDERS', label: 'Reminders & Alarms' },
  { key: 'CAPTURE', label: 'Punch & Capture' },
  { key: 'CORRECTIONS', label: 'Corrections & Data Control' },
  { key: 'FINANCE', label: 'Month Close & Finance' },
  { key: 'ACCESS', label: 'Access & Audit' },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['key'];

// ── Policy version presentation ─────────────────────────────────────────────

export interface VersionSummary {
  id: string;
  name?: string | null;
  version: number;
  status: string;
  effectiveFrom: string | Date | null;
  effectiveTo?: string | Date | null;
  approvedById?: string | null;
}

export const POLICY_STATUS: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  APPROVED: { label: 'Approved, not yet in effect', tone: 'info' },
  ACTIVE: { label: 'In effect', tone: 'positive' },
  SUPERSEDED: { label: 'Superseded', tone: 'muted' },
};

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(d);
}

/**
 * The one sentence a version needs.
 *
 * An effective date is the whole point of a versioned policy, so it is never
 * left implicit: "in effect since" and "takes effect on" are different facts
 * and HR is entitled to see which one they are looking at.
 */
export function versionCaption(v: VersionSummary): string {
  const status = POLICY_STATUS[v.status]?.label ?? v.status;
  if (v.status === 'ACTIVE') return `${status} since ${formatDate(v.effectiveFrom)}`;
  if (v.status === 'APPROVED') return `${status} — takes effect ${formatDate(v.effectiveFrom)}`;
  if (v.status === 'SUPERSEDED') {
    return `${status} — governed ${formatDate(v.effectiveFrom)} to ${formatDate(v.effectiveTo)}`;
  }
  return `${status} — proposed for ${formatDate(v.effectiveFrom)}`;
}

// ── Errors ──────────────────────────────────────────────────────────────────

export interface HttpErrorLike {
  response?: { status?: number; data?: { message?: string | string[] } };
  message?: string;
}

export function describeSettingsError(error: HttpErrorLike | null | undefined): string {
  const status = error?.response?.status;
  const raw = error?.response?.data?.message;
  const fromServer = Array.isArray(raw) ? raw.join(' ') : raw;

  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) {
    return fromServer || 'Attendance settings are managed by HR and administrators.';
  }
  if (status === 404) return fromServer || 'That user could not be found.';
  if (status && status >= 500) {
    return 'Apex OS could not complete that. Nothing was changed.';
  }
  return fromServer || error?.message || 'Something went wrong. Nothing was changed.';
}
