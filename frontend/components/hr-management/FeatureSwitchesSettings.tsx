'use client';

// Settings -> Organization -> Feature switches (Super Admin only).
// Turns the HR Management rollout switches on or off, one at a time, with a
// required reason that is kept in the audit log. Everything is off until a
// Super Admin turns it on. The server checks the role again.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { hrApi, hrKeys, type FeatureFlagKey, type FeatureFlagRow } from './hr-api';

const LABELS: Record<FeatureFlagKey, { name: string; help: string }> = {
  'analytics.hrManagement': { name: 'HR Management', help: 'Main switch. The three tabs below only show while this is on.' },
  'analytics.hrManagement.people': { name: 'HR Management · People', help: 'People tab for HR, admins and team leaders.' },
  'analytics.hrManagement.attendance': { name: 'HR Management · Attendance', help: 'Attendance tab for HR, admins and team leaders.' },
  'analytics.hrManagement.assets': { name: 'HR Management · Assets', help: 'Assets tab for HR, admins and team leaders.' },
  'selfService.myAssets': { name: 'Request to HR', help: 'Self-service page for every signed-in person.' },
  'analytics.workProductivity': { name: 'Work and Productivity', help: 'Main switch. The three tabs below only show while this is on.' },
  'analytics.workProductivity.tickets': { name: 'Work and Productivity · Tickets', help: 'Tickets tab for admins and team leaders.' },
  'analytics.workProductivity.workday': { name: 'Work and Productivity · Workday', help: 'Workday tab for admins and team leaders.' },
  'analytics.workProductivity.productivity': { name: 'Work and Productivity · Work records', help: 'Work records tab (address /productivity) for admins and team leaders.' },
  'analytics.team': { name: 'Team', help: 'Team page for admins, HR and team leaders.' },
};

const card = 'apex-card space-y-3 p-4 sm:p-5';

function SwitchRow({ row }: { row: FeatureFlagRow }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const label = LABELS[row.key];
  const trimmed = reason.trim();
  const valid = trimmed.length >= 3 && trimmed.length <= 500;
  const change = useMutation({
    mutationFn: () => hrApi.setFlag(row.key, !row.on, trimmed),
    onSuccess: (data) => {
      queryClient.setQueryData(hrKeys.flags, data);
      void queryClient.invalidateQueries({ queryKey: hrKeys.access });
      setReason('');
      toast.success(`${label.name} turned ${row.on ? 'off' : 'on'}`);
    },
    onError: () => toast.error('Could not save the change. Try again.'),
  });
  const reasonId = `reason-${row.key}`;

  return (
    <li className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0" style={{ borderColor: 'var(--border-subtle)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">{label.name}</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{label.help}</p>
        </div>
        <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: row.on ? 'var(--accent-subtle)' : 'var(--surface-muted, transparent)', color: row.on ? 'var(--accent)' : 'var(--text-secondary)', border: '1px solid var(--border-primary)' }}>
          {row.on ? 'On' : 'Off'}
        </span>
      </div>
      {row.lastChange && (
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          Last changed {new Date(row.lastChange.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
          {row.lastChange.byName ? ` by ${row.lastChange.byName}` : ''}
          {row.lastChange.reason ? `: ${row.lastChange.reason}` : ''}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor={reasonId} className="sr-only">Reason for turning {label.name} {row.on ? 'off' : 'on'}</label>
        <input
          id={reasonId}
          className="apex-input flex-1 text-sm"
          placeholder={`Reason for turning it ${row.on ? 'off' : 'on'} (required)`}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
        <button
          type="button"
          className="apex-btn apex-btn-secondary text-sm"
          disabled={!valid || change.isPending}
          onClick={() => change.mutate()}
        >
          {change.isPending ? 'Saving…' : row.on ? 'Turn off' : 'Turn on'}
        </button>
      </div>
    </li>
  );
}

export function FeatureSwitchesSettings() {
  const flags = useQuery({ queryKey: hrKeys.flags, queryFn: () => hrApi.listFlags(), retry: false, meta: { persist: false } });

  return (
    <section className={card} aria-label="Feature switches">
      <h2 className="text-lg font-semibold">Feature switches</h2>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        New screens being rolled out. Everything is off until you turn it on. Each change needs a reason and is kept in the audit log.
      </p>
      {flags.isLoading && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>}
      {flags.isError && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Could not load the switches.</p>}
      {flags.data && (
        <ul className="space-y-3">
          {flags.data.flags.map((row) => <SwitchRow key={row.key} row={row} />)}
        </ul>
      )}
    </section>
  );
}
