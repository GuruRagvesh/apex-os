'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import {
  addDataOperator,
  getOverview,
  removeDataOperator,
  searchUsers,
  setFinanceRecipients,
  settingsKeys,
  type SettingsOperator,
  type SettingsOverview,
} from './settings-api';
import { PolicyLifecycle } from './PolicyLifecycle';
import {
  CompOffSettings,
  HalfDayRules,
  LeaveAccrual,
  ReminderSettings,
  WorkingHours,
} from './SettingsSections';
import {
  CAPTURE_CONCEPTS,
  CAPTURE_EXPLANATION,
  POLICY_STATUS,
  SETTINGS_SECTIONS,
  TREATMENT,
  describeSettingsError,
  formatDate,
  renderableFields,
  versionCaption,
  type RenderableField,
  type SettingsSection,
} from './settings-presentation';
import { isHrOrAdmin } from './import-presentation';

/**
 * Attendance Settings — HR's control plane.
 *
 * Everything shown comes from one server read. Nothing on this screen decides
 * whether a field may be edited: the server classifies each one and this
 * renders the classification, so a column nobody reads cannot become a control
 * by somebody adding a form field.
 *
 * Three treatments, deliberately distinct. A real control, a locked row, and an
 * explanation are three different statements about the world, and a disabled
 * toggle says the wrong one.
 */

export function AttendanceSettings() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [section, setSection] = useState<SettingsSection>('OVERVIEW');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Convenience only. The server authorises every call, and returns 403 to
  // anyone who reaches these endpoints another way.
  const mayAdminister = isHrOrAdmin(user as any);

  /**
   * THE CACHE KEY CARRIES THE VIEWER.
   *
   * This response includes `actions` -- what THIS person may do. The policy is
   * the same for everybody; the capabilities are not. A key without the viewer
   * would hand one user's capabilities to the next person in the same tab after
   * a re-login, and the failure is silent: an Activate button the server then
   * refuses, or a hidden one it would have allowed.
   */
  const viewerId = (user as any)?.id ?? (user as any)?.sub ?? null;

  /**
   * NOTHING CAPABILITY-BEARING IS FETCHED UNTIL WE KNOW WHO IS ASKING.
   *
   * A distinct cache key stops one viewer's capabilities being SERVED to
   * another. It does not stop them being RENDERED during the moment between an
   * account switch and the new identity resolving -- the old component is still
   * mounted with the old data, and a page that decides what to show from
   * `actions` would briefly show the previous person's controls.
   *
   * So the query does not run at all until an id exists, and the render below
   * treats an unresolved identity as loading rather than as an empty result.
   */
  const identityResolved = Boolean(viewerId);

  const { data: overview, isLoading, isError } = useQuery({
    queryKey: settingsKeys.overview(viewerId),
    queryFn: getOverview,
    enabled: mayAdminister && identityResolved,
    retry: false,
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: settingsKeys.overview(viewerId) });

  const act = <T,>(fn: () => Promise<T>, success: string) => {
    setError(null);
    setNotice(null);
    return fn()
      .then(() => {
        // Only after the server has confirmed it.
        setNotice(success);
        refresh();
      })
      .catch((e) => setError(describeSettingsError(e)));
  };

  if (!mayAdminister) {
    return (
      <div className="apex-card">
        <p className="apex-text text-sm font-semibold">Not available</p>
        <p className="apex-text-muted mt-1 text-sm">
          Attendance settings are managed by HR and administrators. Preparing imports does not
          include changing how attendance is interpreted.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="apex-text text-xl font-semibold">Attendance Settings</h1>
        <p className="apex-text-muted mt-1 text-sm">
          How attendance is interpreted, who may prepare data, and where the monthly register
          goes.
        </p>
      </header>

      {error && (
        <div role="alert" className="rounded-lg bg-amber-50 p-3 dark:bg-amber-900/20">
          <p className="text-xs text-amber-800 dark:text-amber-300">{error}</p>
        </div>
      )}
      {notice && (
        <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-900/20">
          <p className="text-xs text-emerald-800 dark:text-emerald-300">{notice}</p>
        </div>
      )}

      <div className="flex flex-col gap-4 lg:flex-row">
        <nav className="lg:w-56 lg:shrink-0" aria-label="Settings sections">
          <ul className="flex gap-1.5 overflow-x-auto lg:flex-col lg:overflow-visible">
            {SETTINGS_SECTIONS.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => setSection(s.key)}
                  aria-current={section === s.key ? 'page' : undefined}
                  className={`w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm ${
                    section === s.key
                      ? 'bg-[var(--accent)] text-[var(--text-inverse)]'
                      : 'apex-text-muted hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 flex-1 space-y-4">
          {isLoading && <p className="apex-text-muted py-8 text-center text-sm">Loading…</p>}
          {isError && (
            <div className="apex-card">
              <p className="apex-text text-sm font-semibold">Settings could not be loaded</p>
              <p className="apex-text-muted mt-1 text-sm">
                Nothing has been changed. Try again in a moment.
              </p>
            </div>
          )}

          {overview && section === 'OVERVIEW' && <Overview data={overview} />}
          {overview && section === 'HOURS' && <WorkingHours data={overview} />}
          {overview && section === 'HALF_DAY' && <HalfDayRules data={overview} />}
          {overview && section === 'LEAVE' && <LeaveAccrual />}
          {overview && section === 'COMP_OFF' && <CompOffSettings data={overview} />}
          {overview && section === 'REMINDERS' && <ReminderSettings />}
          {overview && section === 'POLICY' && (
            <div className="space-y-5">
              {/* Lifecycle first: what version is in force and what this viewer
                  may do about it. The classified-field view below stays, since
                  it describes fields the lifecycle console does not. */}
              <PolicyLifecycle viewerId={viewerId} />
              <Policy data={overview} />
            </div>
          )}
          {overview && section === 'CAPTURE' && <Capture data={overview} />}
          {overview && section === 'CORRECTIONS' && (
            <Corrections data={overview} act={act} />
          )}
          {overview && section === 'FINANCE' && <Finance data={overview} act={act} />}
          {overview && section === 'ACCESS' && <Access data={overview} />}
        </div>
      </div>
    </div>
  );
}

// ── Shared pieces ───────────────────────────────────────────────────────────

function Card({ title, subtitle, children }: {
  title: string; subtitle?: string; children: React.ReactNode;
}) {
  return (
    <section className="apex-card">
      <h2 className="apex-text text-sm font-semibold">{title}</h2>
      {subtitle && <p className="apex-text-muted mt-1 text-sm">{subtitle}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: string }) {
  const tones: Record<string, string> = {
    positive: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/25 dark:text-emerald-300',
    info: 'bg-sky-50 text-sky-700 dark:bg-sky-900/25 dark:text-sky-300',
    neutral: 'bg-[var(--surface-2)] apex-text',
    muted: 'apex-text-muted bg-[var(--surface-2)]',
    locked: 'apex-text-muted bg-[var(--surface-2)]',
  };
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${tones[tone] ?? tones.muted}`}>
      {children}
    </span>
  );
}

/**
 * One field, rendered according to what it actually is.
 *
 * An EDITABLE field shows its value plainly in this slice -- policy mutation is
 * a later change, and a control that cannot save would be its own kind of lie.
 */
function Field({ field }: { field: RenderableField }) {
  const style = TREATMENT[field.treatment];
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] py-2.5 last:border-0">
      <div className="min-w-0">
        <p className="apex-text text-sm">{field.label}</p>
        {field.note && <p className="apex-text-muted mt-0.5 text-xs">{field.note}</p>}
        {!field.note && style.hint && (
          <p className="apex-text-muted mt-0.5 text-xs">{style.hint}</p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {style.badge && (
          <Badge tone="locked">
            {field.treatment === 'PROTECTED' ? '🔒 ' : '◌ '}
            {style.badge}
          </Badge>
        )}
        {field.treatment !== 'NOT_CONFIGURABLE' && (
          <span className="apex-text text-sm font-semibold tabular-nums">{field.display}</span>
        )}
      </div>
    </div>
  );
}

// ── Sections ────────────────────────────────────────────────────────────────

function Overview({ data }: { data: SettingsOverview }) {
  const active = data.policy.active;
  return (
    <>
      <Card
        title="Attendance policy in effect"
        subtitle={active ? versionCaption(active) : undefined}
      >
        {active ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={POLICY_STATUS[active.status]?.tone ?? 'muted'}>
              {POLICY_STATUS[active.status]?.label ?? active.status}
            </Badge>
            <span className="apex-text-muted text-sm">
              {active.name} · version {active.version}
            </span>
          </div>
        ) : (
          <p className="apex-text-muted text-sm">
            No published policy version. Attendance is running on the built-in defaults.
          </p>
        )}
      </Card>

      {data.policy.scheduled.length > 0 && (
        <Card
          title="Scheduled to take effect"
          subtitle="Approved changes that will alter how attendance is interpreted from their effective date."
        >
          <ul className="space-y-1.5">
            {data.policy.scheduled.map((v) => (
              <li key={v.id} className="apex-text text-sm">
                Version {v.version} — {versionCaption(v)}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Card title="Data operators">
          <p className="apex-text text-2xl font-semibold tabular-nums">
            {data.dataOperators.length}
          </p>
          <p className="apex-text-muted mt-1 text-xs">May prepare imports. Cannot approve or apply.</p>
        </Card>
        <Card title="Finance register goes to">
          <p className="apex-text text-sm font-medium">{data.finance.recipients?.to ?? '—'}</p>
          <p className="apex-text-muted mt-1 text-xs">
            {data.finance.recipients?.cc.length
              ? `cc ${data.finance.recipients.cc.join(', ')}`
              : 'No copies configured'}
          </p>
        </Card>
      </div>

      <Card
        title="Protected by design"
        subtitle="Properties the system depends on. These are not settings that happen to be off."
      >
        <ul className="space-y-2.5">
          {data.invariants.map((inv) => (
            <li key={inv.label} className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="apex-text text-sm">{inv.label}</p>
                <p className="apex-text-muted mt-0.5 text-xs">{inv.note}</p>
              </div>
              <Badge tone="locked">🔒 {inv.state}</Badge>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function Policy({ data }: { data: SettingsOverview }) {
  const active = data.policy.active;
  const shift = data.policy.shift;
  const fields = useMemo(() => renderableFields(active?.fields), [active]);
  const shiftFields = useMemo(() => renderableFields(shift?.fields), [shift]);

  if (!active) {
    return (
      <Card title="Attendance policy">
        <p className="apex-text-muted text-sm">
          No published policy version yet. Attendance is running on the built-in defaults, and
          those remain in force until a version is published.
        </p>
      </Card>
    );
  }

  return (
    <>
      <Card title={active.name ?? 'Attendance policy'} subtitle={versionCaption(active)}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={POLICY_STATUS[active.status]?.tone ?? 'muted'}>
            {POLICY_STATUS[active.status]?.label ?? active.status}
          </Badge>
          <span className="apex-text-muted text-xs">Version {active.version}</span>
        </div>
        <p className="apex-text-muted mt-3 text-xs">
          Policy changes are made as a new version with its own effective date, so past months
          keep the rules they were calculated under. Editing is not available on this screen yet.
        </p>
      </Card>

      <Card title="Rules">
        {fields.map((f) => <Field key={f.key} field={f} />)}
      </Card>

      {shift && shiftFields.length > 0 && (
        <Card title="Shift timing" subtitle={versionCaption(shift)}>
          {shiftFields.map((f) => <Field key={f.key} field={f} />)}
        </Card>
      )}

      {data.policy.history.length > 1 && (
        <Card title="History">
          <ul className="space-y-1.5">
            {data.policy.history.map((v) => (
              <li key={v.id} className="apex-text-muted text-xs">
                Version {v.version} — {versionCaption(v)}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Capture({ data }: { data: SettingsOverview }) {
  const active = data.policy.active;
  const geofence = useMemo(
    () => renderableFields(active?.fields).filter((f) => f.key === 'geoFenceEnabled'),
    [active],
  );

  return (
    <>
      {geofence.length > 0 && (
        <Card title="Configurable">
          {geofence.map((f) => <Field key={f.key} field={f} />)}
        </Card>
      )}

      {/* Business concepts, not column names. HR reads about photo evidence;
          the field behind it is implementation debris and stays off screen. */}
      <Card title="Capture requirements" subtitle={CAPTURE_EXPLANATION}>
        {CAPTURE_CONCEPTS.map((c) => (
          <div
            key={c.label}
            className="border-b border-[var(--border)] py-2.5 last:border-0"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="apex-text text-sm">{c.label}</p>
              <Badge tone="locked">◌ {c.status}</Badge>
            </div>
            <p className="apex-text-muted mt-1 text-xs">{c.explanation}</p>
          </div>
        ))}
      </Card>

      <Card
        title="Processing mode"
        subtitle={data.protectedState.note}
      >
        {[
          ['Automatic evaluation', data.protectedState.automaticEvaluationEnabled],
          ['Shadow mode', data.protectedState.shadowEnabled],
          ['Official writes', data.protectedState.officialWriteEnabled],
        ].map(([label, on]) => (
          <div key={String(label)} className="flex items-center justify-between border-b border-[var(--border)] py-2.5 last:border-0">
            <span className="apex-text text-sm">{label}</span>
            <div className="flex items-center gap-2">
              <Badge tone="locked">🔒 System protected</Badge>
              <span className="apex-text text-sm font-semibold">{on ? 'On' : 'Off'}</span>
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}

function Corrections({ data, act }: {
  data: SettingsOverview;
  act: <T,>(fn: () => Promise<T>, success: string) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<{ id: string; name: string; email: string }[] | null>(null);
  const [searching, setSearching] = useState(false);

  const find = async () => {
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      const found = await searchUsers(query.trim());
      const existing = new Set(data.dataOperators.map((o) => o.id));
      setCandidates((found ?? []).filter((u) => !existing.has(u.id)).slice(0, 8));
    } catch {
      setCandidates([]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <>
      <Card
        title="Data operators"
        subtitle="Data operators can prepare company-wide attendance imports. They cannot approve or apply their own work."
      >
        {data.dataOperators.length === 0 ? (
          <p className="apex-text-muted text-sm">Nobody currently holds this capability.</p>
        ) : (
          <ul>
            {data.dataOperators.map((op: SettingsOperator) => (
              <li
                key={op.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-2.5 last:border-0"
              >
                <div className="min-w-0">
                  <p className="apex-text text-sm font-medium">{op.name}</p>
                  <p className="apex-text-muted text-xs">
                    {op.email} · {op.role}
                    {op.employeeId ? ` · ${op.employeeId}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    act(() => removeDataOperator(op.id), `${op.name} is no longer a data operator.`)
                  }
                  className="apex-btn-secondary text-xs"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <label htmlFor="op-search" className="apex-text-subtle text-[11px] uppercase tracking-wide">
            Add a data operator
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input
              id="op-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && find()}
              placeholder="Search by name or email"
              className="apex-input min-w-0 flex-1"
            />
            <button type="button" onClick={find} disabled={searching} className="apex-btn-secondary">
              {searching ? 'Searching…' : 'Search'}
            </button>
          </div>

          {candidates && candidates.length === 0 && (
            <p className="apex-text-muted mt-2 text-xs">No matching people who are not already operators.</p>
          )}
          {candidates && candidates.length > 0 && (
            <ul className="mt-2">
              {candidates.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="apex-text-muted text-sm">
                    {c.name} · {c.email}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      act(() => addDataOperator(c.id), `${c.name} can now prepare attendance imports.`)
                    }
                    className="apex-btn-secondary text-xs"
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="apex-text-muted mt-2 text-xs">
            This grants the import preparation capability only. It does not change anybody&apos;s
            role or make them HR.
          </p>
        </div>
      </Card>
    </>
  );
}

function Finance({ data, act }: {
  data: SettingsOverview;
  act: <T,>(fn: () => Promise<T>, success: string) => Promise<void>;
}) {
  const current = data.finance.recipients;
  const [to, setTo] = useState(current?.to ?? '');
  const [cc, setCc] = useState((current?.cc ?? []).join(', '));

  const save = () => {
    const ccList = cc.split(',').map((s) => s.trim()).filter(Boolean);
    return act(
      () => setFinanceRecipients({ to: to.trim(), cc: ccList }),
      'Finance recipients saved.',
    );
  };

  return (
    <>
      <Card
        title="Final attendance register recipients"
        subtitle="Where the finalized monthly register is sent once HR closes a month."
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="fin-to" className="apex-text-subtle text-[11px] uppercase tracking-wide">
              To
            </label>
            <input
              id="fin-to"
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="apex-input mt-1 w-full"
            />
            <p className="apex-text-muted mt-1 text-xs">
              One recipient acts on the report. The others review.
            </p>
          </div>
          <div>
            <label htmlFor="fin-cc" className="apex-text-subtle text-[11px] uppercase tracking-wide">
              Copy to
            </label>
            <input
              id="fin-cc"
              value={cc}
              onChange={(e) => setCc(e.target.value)}
              placeholder="comma separated"
              className="apex-input mt-1 w-full"
            />
          </div>
          <button type="button" onClick={save} className="apex-btn-primary">
            Save recipients
          </button>
        </div>
      </Card>

      <Card title="Delivery rules" subtitle="How Apex OS protects Finance from a duplicate register.">
        <ul className="space-y-2 text-sm">
          <li className="apex-text-muted">
            <span className="apex-text font-medium">Sent</span> — never re-sent automatically.
          </li>
          <li className="apex-text-muted">
            <span className="apex-text font-medium">Refused by the provider</span> — safe to retry;
            nothing was delivered.
          </li>
          <li className="apex-text-muted">
            <span className="apex-text font-medium">Delivery uncertain</span> — retried with the
            same key while the provider still recognises it, then stopped for a human to check
            with Finance.
          </li>
        </ul>
      </Card>
    </>
  );
}

function Access({ data }: { data: SettingsOverview }) {
  return (
    <>
      <Card
        title="Who can change attendance"
        subtitle="HR authority and roles are managed in People / Administration. This screen shows them; it cannot grant them."
      >
        <ul>
          {data.dataOperators.map((op) => (
            <li key={op.id} className="flex items-center justify-between gap-2 border-b border-[var(--border)] py-2.5 last:border-0">
              <div>
                <p className="apex-text text-sm">{op.name}</p>
                <p className="apex-text-muted text-xs">{op.email}</p>
              </div>
              <Badge tone="info">Prepares imports</Badge>
            </li>
          ))}
        </ul>
        {data.dataOperators.length === 0 && (
          <p className="apex-text-muted text-sm">No data operators.</p>
        )}
      </Card>

      <Card title="Team leads and managers">
        <p className="apex-text-muted text-sm">
          A manager or team lead sees attendance for their own reporting employees. That comes
          from their role, not from any setting here, and being a data operator neither adds to
          it nor takes from it.
        </p>
      </Card>

      <Card title="Weekly offs">
        {data.calendar.weeklyOff ? (
          <>
            <p className="apex-text text-sm">
              {data.calendar.weeklyOff.everySunday ? 'Every Sunday' : 'No Sunday rule'}
              {data.calendar.weeklyOff.secondSaturday ? ', 2nd Saturday' : ''}
              {data.calendar.weeklyOff.fourthSaturday ? ', 4th Saturday' : ''}
            </p>
            <p className="apex-text-muted mt-1 text-xs">
              In effect since {formatDate(data.calendar.weeklyOff.effectiveFrom)}
            </p>
            <div className="mt-2 flex items-start gap-2">
              <Badge tone="locked">◌ Read only</Badge>
              <p className="apex-text-muted text-xs">{data.calendar.weeklyOff.warning}</p>
            </div>
          </>
        ) : (
          <p className="apex-text-muted text-sm">No weekly off policy configured.</p>
        )}
      </Card>
    </>
  );
}
