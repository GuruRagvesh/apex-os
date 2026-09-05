'use client';

/**
 * The Attendance Settings sections that describe policy rather than edit it.
 *
 * WIRING, NOT LOGIC. Every decision these render was made and tested
 * elsewhere: fractions, ladder bands, half-day asymmetry and required-presence
 * attribution all come from policy-presentation.ts, which the backend suite
 * exercises. Nothing here computes a policy value.
 *
 * The three treatments established earlier still apply. A setting is either a
 * real control, a locked invariant with a reason, or an explanation -- and
 * never a disabled input standing in for a feature that does not exist.
 */

import {
  HALF_DAY_INCOMPLETE_NOTE,
  durationLabel,
  fractionLabel,
  halfDayRules,
  ladderBands,
  presenceDisplay,
} from './policy-presentation';
import type { SettingsOverview } from './settings-api';

// ─────────────────────────────────────────────────────────────────────────────
// Shared pieces
// ─────────────────────────────────────────────────────────────────────────────

function Section({ title, subtitle, children }: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="apex-text text-base font-semibold">{title}</h2>
        {subtitle && <p className="apex-text-muted mt-0.5 text-xs">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-slate-200/60 py-2.5 last:border-0 dark:border-slate-700/60 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <span className="apex-text-muted text-sm">{label}</span>
      <span className="apex-text text-sm font-medium sm:text-right">{value}</span>
      {note && <span className="apex-text-muted w-full text-xs sm:order-last">{note}</span>}
    </div>
  );
}

/** A rule the system enforces and HR does not set. Explained, never disabled. */
function Protected({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
      <div className="flex items-center gap-2">
        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-700 dark:text-slate-300">
          System protected
        </span>
        <span className="apex-text text-sm font-medium">{title}</span>
      </div>
      <p className="apex-text-muted mt-1.5 text-xs leading-relaxed">{children}</p>
    </div>
  );
}

/** Reads a value out of the classified-field list the overview returns. */
function fieldValue(fields: { key: string; value: unknown }[] | undefined, key: string) {
  return fields?.find((f) => f.key === key)?.value ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Working hours
// ─────────────────────────────────────────────────────────────────────────────

export function WorkingHours({ data }: { data: SettingsOverview }) {
  const shift = data.policy.shift?.fields;
  const policy = data.policy.active?.fields;

  // ONE number, with its source. The two legacy columns are never both shown.
  const presence = presenceDisplay({
    resolvedRequiredPresenceMinutes:
      (fieldValue(shift, 'minimumWorkingMinutes') as number) ??
      (fieldValue(policy, 'minimumWorkingMinutes') as number) ??
      null,
    requiredPresenceSource: fieldValue(shift, 'minimumWorkingMinutes') !== null
      ? 'SHIFT_POLICY'
      : fieldValue(policy, 'minimumWorkingMinutes') !== null
        ? 'ATTENDANCE_POLICY'
        : 'SYSTEM_FALLBACK',
    requiredPresenceReadOnly: true,
    requiredPresenceDiverges:
      fieldValue(shift, 'minimumWorkingMinutes') !== null &&
      fieldValue(policy, 'minimumWorkingMinutes') !== null &&
      fieldValue(shift, 'minimumWorkingMinutes') !== fieldValue(policy, 'minimumWorkingMinutes'),
  });

  return (
    <Section
      title="Working Hours"
      subtitle="The company day, and how much of it attendance expects."
    >
      <div className="apex-card p-4">
        <Row label="Official start" value={String(fieldValue(shift, 'startTime') ?? '—')} />
        <Row label="Official end" value={String(fieldValue(shift, 'endTime') ?? '—')} />
        <Row
          label="Required office presence"
          value={
            <span className="flex flex-col items-end">
              <span>{presence.value}</span>
              <span className="apex-text-muted text-xs font-normal">
                Source: {presence.sourceLabel}
              </span>
            </span>
          }
        />
      </div>

      {presence.warning && (
        <div role="alert" className="rounded-lg bg-amber-50 p-3 dark:bg-amber-900/20">
          <p className="text-xs text-amber-800 dark:text-amber-300">{presence.warning}</p>
        </div>
      )}

      <p className="apex-text-muted text-xs leading-relaxed">
        Office presence is the time between punch in and punch out. Breaks do not reduce
        it — the workday view reports effective work separately.
      </p>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Half-day rules
// ─────────────────────────────────────────────────────────────────────────────

export function HalfDayRules({ data }: { data: SettingsOverview }) {
  // Reads the leave policy the overview already carries; no second source.
  const leave = (data as any)?.policy?.leave?.fields as { key: string; value: unknown }[] | undefined;

  const rules = halfDayRules({
    firstHalfInEarliest: String(fieldValue(leave, 'firstHalfInEarliest') ?? '09:30'),
    firstHalfInLatest: String(fieldValue(leave, 'firstHalfInLatest') ?? '10:30'),
    firstHalfRequiredPresenceMinutes:
      (fieldValue(leave, 'firstHalfRequiredPresenceMinutes') as number) ?? 240,
    secondHalfInEarliest: String(fieldValue(leave, 'secondHalfInEarliest') ?? '14:00'),
    secondHalfInLatest: String(fieldValue(leave, 'secondHalfInLatest') ?? '14:30'),
    secondHalfOutTime: String(fieldValue(leave, 'secondHalfOutTime') ?? '18:30'),
  });

  return (
    <Section
      title="Half-Day Rules"
      subtitle="What is expected on a day where half is approved leave."
    >
      {rules.map((rule) => (
        <div key={rule.session} className="apex-card p-4">
          {/* The label names BOTH halves. Repeating the stored value would read
              backwards to half the people looking at it. */}
          <h3 className="apex-text text-sm font-semibold">{rule.label}</h3>
          <div className="mt-2">
            <Row label="Arrival window" value={rule.arrivalWindow} />
            <Row
              label="Counts as complete when"
              value={
                <span className="flex flex-col items-end">
                  <span>{rule.completion}</span>
                  <span className="apex-text-muted text-xs font-normal">
                    {rule.completionKind === 'DURATION'
                      ? 'Measured as a duration'
                      : 'Measured as a leaving time'}
                  </span>
                </span>
              }
            />
          </div>
        </div>
      ))}

      {/* The asymmetry is stated rather than smoothed over: presenting both as
          durations would be a tidier screen describing a system that does not
          exist. */}
      <p className="apex-text-muted text-xs leading-relaxed">
        The two halves are measured differently. A first half is complete after a required
        amount of time; a second half is complete once the employee stays until the set
        leaving time — so an earlier afternoon arrival is present for longer.
      </p>

      <p className="apex-text-muted text-xs leading-relaxed">{HALF_DAY_INCOMPLETE_NOTE}</p>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Leave and accrual
// ─────────────────────────────────────────────────────────────────────────────

const ENTITLEMENTS = [
  { category: 'Confirmed', casual: '1 day per eligible month', emergency: '2 days per year' },
  { category: 'Probation', casual: '1 day per eligible month', emergency: 'None' },
  { category: 'Intern', casual: '1 day per eligible month', emergency: 'None' },
  {
    category: 'Consultant',
    casual: 'Policy not configured',
    emergency: 'Policy not configured',
    unresolved: true,
  },
];

export function LeaveAccrual() {
  return (
    <Section
      title="Leave & Accrual"
      subtitle="What each employment category earns, and what attendance may spend."
    >
      <div className="apex-card overflow-x-auto p-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="apex-text-muted text-left text-xs">
              <th className="pb-2 font-medium">Employment</th>
              <th className="pb-2 font-medium">Casual leave</th>
              <th className="pb-2 font-medium">Emergency leave</th>
            </tr>
          </thead>
          <tbody>
            {ENTITLEMENTS.map((row) => (
              <tr key={row.category} className="border-t border-slate-200/60 dark:border-slate-700/60">
                <td className="apex-text py-2.5 font-medium">{row.category}</td>
                <td className={`py-2.5 ${row.unresolved ? 'apex-text-muted italic' : 'apex-text'}`}>
                  {row.casual}
                </td>
                <td className={`py-2.5 ${row.unresolved ? 'apex-text-muted italic' : 'apex-text'}`}>
                  {row.emergency}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="apex-text-muted text-xs leading-relaxed">
        Casual leave accrues month by month from the joining month, so a month that has not
        arrived yet cannot be taken early. Emergency leave is not prorated — a confirmed
        employee joining in December still has both days.
      </p>

      <Protected title="Attendance consequences consume casual leave only">
        When an attendance consequence is settled, it draws on casual leave and nothing
        else. Emergency leave is never consumed automatically, even when it is available:
        it is applied for and approved. Anything casual leave cannot cover is reported to
        Finance as unpaid day-equivalents; attendance does not calculate money.
      </Protected>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Comp off
// ─────────────────────────────────────────────────────────────────────────────

export function CompOffSettings({ data }: { data: SettingsOverview }) {
  const leave = (data as any)?.policy?.leave?.fields as { key: string; value: unknown }[] | undefined;
  const expiryDays = (fieldValue(leave, 'compOffExpiryDays') as number) ?? 30;

  return (
    <Section title="Comp Off" subtitle="How long a comp off lasts, and who may extend it.">
      <div className="apex-card p-4">
        <Row label="Default validity" value={`${expiryDays} days from the date granted`} />
        <Row label="Maximum total validity" value="2 months from the date granted" />
        <Row label="Extension may be approved by" value="Direct manager or administrator" />
        <Row label="HR notified on grant" value="Yes" />
      </div>

      <p className="apex-text-muted text-xs leading-relaxed">
        The maximum is a total, not an addition: an extension moves the expiry to at most two
        months after the grant, rather than adding two months to the original month.
      </p>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Reminders
// ─────────────────────────────────────────────────────────────────────────────

export function ReminderSettings() {
  return (
    <Section
      title="Reminders & Alarms"
      subtitle="Nudges only. None of this affects attendance or the break allowance."
    >
      <div className="apex-card p-4">
        <h3 className="apex-text mb-1 text-sm font-semibold">Break reminder</h3>
        <Row label="Automatic alarms" value="3" />
        <Row label="Repeats every" value="5 minutes" />
        <Row label="Snooze options" value="5 or 10 minutes" />
        <Row label="Stop alarm" value="Silences the reminder; the break continues" />
        <Row label="Resume work" value="Ends the break through the workday engine" />
      </div>

      <div className="apex-card p-4">
        <h3 className="apex-text mb-1 text-sm font-semibold">Workday completion</h3>
        <Row label="Notification" value="Once, with sound" />
        <Row label="Repeats" value="None" />
        <Row label="Completion banner" value="Shown when the required hours are met" />
      </div>

      <Protected title="A reminder is not an attendance input">
        Snoozing a break reminder postpones a notification. It grants no additional break
        time, and it changes neither presence nor the permitted break allowance — those are
        decided from punch evidence by the attendance engine.
      </Protected>
    </Section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The arrival ladder, used by the Attendance Rules section
// ─────────────────────────────────────────────────────────────────────────────

export function ArrivalLadder({ policy }: { policy: Parameters<typeof ladderBands>[0] }) {
  const bands = ladderBands(policy);

  if (bands.length === 0) {
    // No invented defaults. A policy we cannot read is reported as such.
    return (
      <p className="apex-text-muted text-xs">
        The arrival thresholds are not configured on this policy version.
      </p>
    );
  }

  return (
    <ol className="space-y-1.5">
      {bands.map((band) => (
        <li
          key={band.label}
          className="flex items-baseline gap-3 rounded-lg border border-slate-200/70 px-3 py-2 dark:border-slate-700/70"
        >
          <span className="apex-text w-32 shrink-0 text-xs font-semibold tabular-nums">
            {band.to ? `${band.from} – ${band.to}` : `After ${band.from}`}
          </span>
          <span className="apex-text text-sm font-medium">{band.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Penalty rows, as fractions of a day. Units never reach the screen. */
export function PenaltyRows({ policy }: { policy: Record<string, any> | null | undefined }) {
  const rows: [string, number | null][] = [
    ['Late arrival', policy?.lateLoginPenaltyUnits ?? null],
    ['Half-day arrival', policy?.halfDayArrivalPenaltyUnits ?? null],
    ['Full-day arrival', policy?.fullDayPenaltyUnits ?? null],
    ['Required hours not completed', policy?.presenceShortfallPenaltyUnits ?? null],
    ['Maximum in one day', policy?.dailyMaximumPenaltyUnits ?? null],
  ];

  return (
    <div className="apex-card p-4">
      {rows.map(([label, units]) => (
        <Row key={label} label={label} value={fractionLabel(units)} />
      ))}
    </div>
  );
}

export { durationLabel, fractionLabel };
