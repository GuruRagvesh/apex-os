'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Clock3, Database, MailCheck, RefreshCw, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import toast from 'react-hot-toast';
import { settingsApi } from '@/lib/api';

type SystemOverview = {
  attendance: Record<string, boolean>;
  workday: {
    timezone?: string;
    minimumWorkdayMinutes?: number;
    employeeTiming?: { start?: string; end?: string; flexible?: boolean };
    tlTiming?: { entryStart?: string; entryEnd?: string; exitStart?: string; exitEnd?: string; minimumWorkdayMinutes?: number };
    managerTiming?: { flexible?: boolean };
    autoClose?: boolean;
    autoCloseTime?: string;
  };
  serviceLevels: Record<string, number>;
  reviewServiceLevels: Record<string, number>;
  leaveQuotas: Record<string, number>;
  workingDays: string | null;
  leave: { leaveAuthorityEnabled?: boolean; policies?: Array<{ id: string; name: string; version: number; effectiveFrom: string; effectiveTo?: string | null; totalPaidLeaves: number; casualLeaveAllocation: number; sickLeaveAllocation: number }> };
};

function StatusPill({ enabled }: { enabled: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{
        backgroundColor: enabled ? 'var(--success-subtle, var(--accent-subtle))' : 'var(--bg-tertiary)',
        color: enabled ? 'var(--success, var(--accent))' : 'var(--text-secondary)',
      }}
    >
      {enabled && <CheckCircle2 size={13} aria-hidden="true" />}
      {enabled ? 'On' : 'Off'}
    </span>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--surface-elevated)' }}>
    <p className="text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
    <p className="mt-1 text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{value}</p>
    <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{hint}</p>
  </div>;
}

/**
 * Super Admin-only operational overview. Rule editing lives in Policy Center.
 */
export function SystemSettingsSection({ onOpenPolicies }: { onOpenPolicies: () => void }) {
  const [section, setSection] = useState<'overview' | 'work' | 'delivery'>('overview');
  const [testRecipient, setTestRecipient] = useState('');
  const overview = useQuery({ queryKey: ['settings', 'system-overview'], queryFn: () => settingsApi.getSystemOverview() as Promise<SystemOverview> });
  const sendTestEmail = useMutation({
    mutationFn: () => settingsApi.testEmail(testRecipient.trim()),
    onSuccess: () => toast.success('Test email sent.'),
    onError: (error: any) => toast.error(error?.response?.data?.message ?? 'Could not send the test email.'),
  });

  if (overview.isLoading) {
    return <div className="space-y-5" aria-busy="true" aria-label="Loading system settings">
      <div className="h-28 animate-pulse rounded-2xl" style={{ backgroundColor: 'var(--surface-card)' }} />
      <div className="grid gap-4 md:grid-cols-3">{Array.from({ length: 3 }).map((_, index) => <div key={index} className="h-36 animate-pulse rounded-2xl" style={{ backgroundColor: 'var(--surface-card)' }} />)}</div>
    </div>;
  }

  if (overview.isError || !overview.data) {
    return <section className="apex-card mx-auto max-w-2xl p-8 text-center" aria-labelledby="system-settings-error">
      <AlertTriangle className="mx-auto" size={28} style={{ color: 'var(--warning, var(--accent))' }} aria-hidden="true" />
      <h2 id="system-settings-error" className="mt-3 text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>System settings are unavailable</h2>
      <p className="mx-auto mt-2 max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>The secure system overview could not be loaded. Try again, or check the API connection.</p>
      <button type="button" onClick={() => overview.refetch()} className="apex-btn apex-btn-secondary mt-5 inline-flex min-h-11 items-center gap-2">
        <RefreshCw size={16} aria-hidden="true" /> Try again
      </button>
    </section>;
  }

  const { attendance, workday, serviceLevels, reviewServiceLevels, leave, leaveQuotas, workingDays } = overview.data;
  const attendanceControls = [
    ['Punch evidence', attendance.punchEvidenceEnabled, 'Records source evidence for attendance calculations.'],
    ['Leave authority', attendance.leaveAuthorityEnabled, 'Uses versioned leave policy for duration and paid leave allocation.'],
    ['Approval chain', attendance.leaveApprovalEnabled, 'Routes leave through the configured manager and HR approvals.'],
    ['Regularization', attendance.regularizationEnabled, 'Allows reviewed attendance corrections.'],
    ['Shadow calculation', attendance.shadowEnabled, 'Calculates results without making them official.'],
    ['Automatic evaluation', attendance.automaticEvaluationEnabled, 'Runs attendance evaluation automatically.'],
    ['Official writes', attendance.officialWriteEnabled, 'Allows evaluated results to update official attendance.'],
  ] as const;

  return <div className="space-y-6">
    <header className="apex-card flex flex-col gap-4 p-6 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div className="flex items-center gap-2" style={{ color: 'var(--accent)' }}><SlidersHorizontal size={18} aria-hidden="true" /><span className="text-xs font-semibold uppercase tracking-widest">Platform controls</span></div>
        <h1 className="mt-2 text-2xl font-semibold" style={{ color: 'var(--text-primary)' }}>System settings</h1>
        <p className="mt-1 max-w-2xl text-sm" style={{ color: 'var(--text-secondary)' }}>Review live operational controls and test delivery. Edit effective dated rules in System Policies.</p>
      </div>
      <span className="inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold" style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}><ShieldCheck size={15} aria-hidden="true" /> Super Admin</span>
    </header>

    <nav className="flex flex-wrap gap-2" aria-label="System settings sections">
      {([['overview', 'Overview'], ['work', 'Work rules'], ['delivery', 'Delivery']] as const).map(([key, label]) => <button key={key} type="button" onClick={() => setSection(key)} aria-current={section === key ? 'page' : undefined} className="apex-btn min-h-11 px-4" style={{ backgroundColor: section === key ? 'var(--accent-subtle)' : 'var(--surface-card)', color: section === key ? 'var(--accent)' : 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}>{label}</button>)}
    </nav>

    {section === 'overview' && <section aria-labelledby="system-summary-heading">
      <div className="mb-3 flex items-center gap-2"><Activity size={18} style={{ color: 'var(--accent)' }} aria-hidden="true" /><h2 id="system-summary-heading" className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Control summary</h2></div>
      <div className="grid gap-4 md:grid-cols-3">
        <Metric label="Attendance controls" value={`${attendanceControls.filter(([, enabled]) => enabled).length} of ${attendanceControls.length} on`} hint="See Work rules for each control and its effect." />
        <Metric label="Leave authority" value={leave.leaveAuthorityEnabled ? 'Versioned' : 'Legacy'} hint={leave.leaveAuthorityEnabled ? `${leave.policies?.length ?? 0} current policy series` : 'Legacy allocations remain authoritative'} />
        <Metric label="Service levels" value={`${Object.keys(serviceLevels).length} priorities`} hint="Execution and review targets are in Work rules." />
      </div>
      <div className="mt-4 flex flex-wrap gap-3"><button type="button" onClick={() => setSection('work')} className="apex-btn apex-btn-secondary min-h-11">Review work rules</button><button type="button" onClick={onOpenPolicies} className="apex-btn apex-btn-secondary min-h-11">Edit system policies</button><button type="button" onClick={() => setSection('delivery')} className="apex-btn apex-btn-secondary min-h-11">Check delivery</button></div>
    </section>}

    {section === 'work' && <><div className="rounded-xl border p-4 text-sm" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--accent-subtle)', color: 'var(--text-secondary)' }}><strong style={{ color: 'var(--text-primary)' }}>Current rules in use.</strong> These values come from live configuration. <button type="button" onClick={onOpenPolicies} className="font-semibold underline" style={{ color: 'var(--accent)' }}>Open System Policies to edit and publish rules.</button></div>
    <section className="apex-card p-6" aria-labelledby="attendance-controls-heading">
      <div className="flex items-start gap-3"><Database size={20} style={{ color: 'var(--accent)' }} aria-hidden="true" /><div><h2 id="attendance-controls-heading" className="font-semibold" style={{ color: 'var(--text-primary)' }}>Attendance safety controls</h2><p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Current runtime configuration. Changing these controls needs an impact review and an audited release workflow.</p></div></div>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {attendanceControls.map(([label, enabled, description]) => <li key={label} className="flex items-start justify-between gap-3 rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border-subtle)' }}><div><span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{label}</span><p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{description}</p></div><StatusPill enabled={enabled} /></li>)}
      </ul>
    </section>

    <div className="grid gap-5 xl:grid-cols-2">
      <section className="apex-card p-6" aria-labelledby="workday-controls-heading">
        <div className="flex items-start gap-3"><Clock3 size={20} style={{ color: 'var(--accent)' }} aria-hidden="true" /><div><h2 id="workday-controls-heading" className="font-semibold" style={{ color: 'var(--text-primary)' }}>Business time</h2><p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>The shared timing baseline used by workday and attendance services.</p></div></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Metric label="Timezone" value={workday.timezone ?? 'Not set'} hint="Company business time" />
          <Metric label="Working days" value={workingDays ?? 'Not set'} hint="Company schedule" />
          <Metric label="Minimum day" value={workday.minimumWorkdayMinutes != null ? `${workday.minimumWorkdayMinutes} min` : 'Not set'} hint="Attendance baseline" />
          <Metric label="Employee hours" value={workday.employeeTiming?.start && workday.employeeTiming?.end ? `${workday.employeeTiming.start}–${workday.employeeTiming.end}` : 'Not set'} hint={workday.employeeTiming?.flexible ? 'Flexible' : 'Fixed window'} />
          <Metric label="Team lead entry" value={workday.tlTiming?.entryStart && workday.tlTiming?.entryEnd ? `${workday.tlTiming.entryStart}–${workday.tlTiming.entryEnd}` : 'Not set'} hint="Arrival window" />
          <Metric label="Team lead exit" value={workday.tlTiming?.exitStart && workday.tlTiming?.exitEnd ? `${workday.tlTiming.exitStart}–${workday.tlTiming.exitEnd}` : 'Not set'} hint="Departure window" />
          <Metric label="Manager hours" value={workday.managerTiming?.flexible ? 'Flexible' : 'Fixed'} hint="Manager timing rule" />
          <Metric label="Auto-close" value={workday.autoClose ? 'Enabled' : 'Off'} hint="End-of-day safeguard" />
          <Metric label="Auto-close time" value={workday.autoCloseTime ?? 'Not set'} hint="Local business time" />
        </div>
      </section>

      <section className="apex-card p-6" aria-labelledby="leave-controls-heading">
        <h2 id="leave-controls-heading" className="font-semibold" style={{ color: 'var(--text-primary)' }}>Leave allocation</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>{leave.leaveAuthorityEnabled ? 'Versioned leave policy is authoritative.' : 'Legacy role allocations are currently authoritative.'}</p>
        {leave.leaveAuthorityEnabled ? <div className="mt-5 space-y-3">{(leave.policies ?? []).length ? leave.policies?.map((policy) => <div key={policy.id} className="rounded-xl border p-4" style={{ borderColor: 'var(--border-subtle)' }}><p className="font-medium" style={{ color: 'var(--text-primary)' }}>{policy.name} · v{policy.version}</p><p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>Effective {policy.effectiveFrom?.slice(0, 10) ?? 'date unavailable'}{policy.effectiveTo ? ` to ${policy.effectiveTo.slice(0, 10)}` : ''}</p><p className="mt-2 text-sm" style={{ color: 'var(--text-primary)' }}>{policy.totalPaidLeaves} paid days · {policy.casualLeaveAllocation} casual · {policy.sickLeaveAllocation} sick</p></div>) : <p className="rounded-xl border p-4 text-sm" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>No current leave policy series was returned. Review the leave configuration before relying on versioned allocation.</p>}</div> : <div className="mt-5 grid gap-3 sm:grid-cols-2">{Object.entries(leaveQuotas).map(([role, days]) => <Metric key={role} label={role.replaceAll('_', ' ').toLowerCase()} value={`${days} days`} hint="Current legacy allocation" />)}</div>}
      </section>
    </div>

    <section className="apex-card p-6" aria-labelledby="sla-controls-heading"><h2 id="sla-controls-heading" className="font-semibold" style={{ color: 'var(--text-primary)' }}>Service levels</h2><p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Current execution and review targets, in hours, by ticket priority.</p><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm"><thead><tr style={{ color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-subtle)' }}><th className="py-2 font-medium">Priority</th><th className="py-2 font-medium">Execution</th><th className="py-2 font-medium">Review</th></tr></thead><tbody>{['URGENT', 'HIGH', 'MEDIUM', 'LOW'].map((priority) => <tr key={priority} style={{ color: 'var(--text-primary)', borderBottom: '1px solid var(--border-subtle)' }}><th className="py-3 font-medium">{priority}</th><td className="py-3">{serviceLevels[priority] == null ? '—' : `${serviceLevels[priority]} h`}</td><td className="py-3">{reviewServiceLevels[priority] == null ? '—' : `${reviewServiceLevels[priority]} h`}</td></tr>)}</tbody></table></div></section>
    </>}

    {section === 'delivery' && <section className="apex-card p-6" aria-labelledby="delivery-controls-heading">
        <div className="flex items-start gap-3"><MailCheck size={20} style={{ color: 'var(--accent)' }} aria-hidden="true" /><div><h2 id="delivery-controls-heading" className="font-semibold" style={{ color: 'var(--text-primary)' }}>Email delivery</h2><p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Send a test through the configured Resend delivery path. Credentials are never displayed here.</p></div></div>
        <form className="mt-5 space-y-3" onSubmit={(event) => { event.preventDefault(); if (!testRecipient.trim()) { toast.error('Enter a recipient email address.'); return; } sendTestEmail.mutate(); }}>
          <label htmlFor="system-test-email" className="apex-label">Test recipient</label>
          <div className="flex flex-col gap-3 sm:flex-row"><input id="system-test-email" type="email" autoComplete="email" required value={testRecipient} onChange={(event) => setTestRecipient(event.target.value)} placeholder="you@company.com" className="apex-input min-h-11 flex-1" />
            <button type="submit" disabled={sendTestEmail.isPending} className="apex-btn apex-btn-secondary min-h-11 disabled:opacity-60">{sendTestEmail.isPending ? 'Sending…' : 'Send test email'}</button></div>
        </form>
      </section>
    }

    {section === 'overview' && <aside className="rounded-2xl border p-5" style={{ borderColor: 'var(--border-primary)', backgroundColor: 'var(--accent-subtle)' }} aria-label="System settings guidance">
      <h2 className="font-semibold" style={{ color: 'var(--text-primary)' }}>What belongs elsewhere</h2>
      <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Company conduct, leave and workplace rules belong in Policy Center. Roles and permissions belong in Users &amp; Roles. Retention, legal holds and employee-data decisions remain in Compliance.</p>
    </aside>}
  </div>;
}
