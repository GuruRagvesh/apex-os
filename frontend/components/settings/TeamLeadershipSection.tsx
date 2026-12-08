'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Select } from '@apex/shared-ui';
import { CheckCircle2 } from 'lucide-react';
import { usersApi } from '@apex/core-users/api';
import { DEFAULT_TEAM_PREFERENCES, readTeamPreferences, type TeamPreferences } from '@apex/intelligence-dashboard';
import { InfoTip, SettingsBox, btnPrimary } from './settings-ui';

function Toggle({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: () => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}
    className="relative h-6 w-11 flex-none rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
    style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--bg-tertiary)', border: '1px solid var(--border-primary)' }}>
    <span className="absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-transform" style={{ left: checked ? 'calc(100% - 1.25rem)' : '0.2rem' }} />
  </button>;
}

/** Rule name with its explanation as an ⓘ tip beside it (owner, 2026-11-26). */
function Rule({ title, description, checked, disabled, onChange }: { title: string; description: string; checked: boolean; disabled: boolean; onChange: () => void }) {
  return <div className="flex items-center justify-between gap-5 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }}>
    <span className="flex min-w-0 items-center gap-1.5">
      <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</p>
      <InfoTip text={description} />
    </span>
    <Toggle checked={checked} disabled={disabled} onChange={onChange} label={title} />
  </div>;
}

function FieldLabel({ label, tip }: { label: string; tip: string }) {
  return <span className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{label}<InfoTip text={tip} /></span>;
}

export function TeamLeadershipSection() {
  const [preferences, setPreferences] = useState<TeamPreferences>(DEFAULT_TEAM_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    usersApi.getPreferences()
      .then((result: any) => { if (mounted) setPreferences(readTeamPreferences(result?.teamSettings)); })
      .catch(() => { if (mounted) toast.error('Team operations could not be loaded'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  const update = <K extends keyof TeamPreferences>(key: K, value: TeamPreferences[K]) =>
    setPreferences((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      await usersApi.updatePreferences({ teamSettings: preferences });
      toast.success('Team operations saved');
    } catch (error: any) {
      toast.error(error?.message || 'Team operations could not be saved');
    } finally {
      setSaving(false);
    }
  };

  const disabled = loading || saving;
  return <section className="space-y-4" aria-label="Operations">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-1.5 text-[20px] font-bold leading-7" style={{ color: 'var(--text-primary)' }}>Operations<InfoTip align="left" text="Set working rules for the team you manage." /></h2>
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent-text)' }}><CheckCircle2 size={14} /> Your managed team</span>
    </div>

    <div className="grid items-start gap-4 xl:grid-cols-2">
      <SettingsBox title="Work assignment">
        <div className="-mt-3">
          <Rule title="Require an owner" description="Do not let work enter the team queue without one accountable owner." checked={preferences.requireAssignee} disabled={disabled} onChange={() => update('requireAssignee', !preferences.requireAssignee)} />
          <Rule title="Require a due date" description="Require a delivery date so the team can sequence work and identify delay." checked={preferences.requireDueDate} disabled={disabled} onChange={() => update('requireDueDate', !preferences.requireDueDate)} />
          <Rule title="Require a reassignment reason" description="Keep a record of why ownership changed when work is handed over." checked={preferences.reassignRequiresReason} disabled={disabled} onChange={() => update('reassignRequiresReason', !preferences.reassignRequiresReason)} />
        </div>
      </SettingsBox>

      <SettingsBox title="Capacity & escalation">
        <div className="space-y-4">
          <label className="block"><FieldLabel label="When a teammate is at capacity" tip="Choose whether assignment is warned about or stopped for review." /><Select className="w-full" triggerClassName="apex-input mt-2 w-full" value={preferences.workloadGuardrail} disabled={disabled} onChange={(event) => update('workloadGuardrail', event.target.value as TeamPreferences['workloadGuardrail'])}><option value="warn">Warn the assigner</option><option value="block">Block until reviewed</option></Select></label>
          <label className="block"><FieldLabel label="Escalate unattended work after" tip="Escalation reminders surface work that remains unassigned or unaddressed." /><Select className="w-full" triggerClassName="apex-input mt-2 w-full" value={preferences.escalationWindowHours} disabled={disabled} onChange={(event) => update('escalationWindowHours', Number(event.target.value) as TeamPreferences['escalationWindowHours'])}><option value={4}>4 hours</option><option value={8}>8 hours</option><option value={24}>24 hours</option></Select></label>
          <Rule title="Notify me about unassigned work" description="Receive an alert when team work has no owner." checked={preferences.notifyOnUnassigned} disabled={disabled} onChange={() => update('notifyOnUnassigned', !preferences.notifyOnUnassigned)} />
        </div>
      </SettingsBox>
    </div>

    <SettingsBox title="Approval routing">
      <div className="max-w-xl"><label className="block"><FieldLabel label="First operational approver" tip="Sets the team’s preferred route. HR and organization approval authority stays unchanged." /><Select className="w-full" triggerClassName="apex-input mt-2 w-full" value={preferences.approvalRoute} disabled={disabled} onChange={(event) => update('approvalRoute', event.target.value as TeamPreferences['approvalRoute'])}><option value="reporting_manager">Reporting manager</option><option value="team_lead">Team lead</option></Select></label></div>
    </SettingsBox>

    <div className="flex items-center justify-end gap-2">
      <InfoTip align="right" text="Team operations do not change company policies, roles, reporting lines, or HR approval authority." />
      <button type="button" onClick={save} disabled={disabled} className={btnPrimary}>{saving ? 'Saving…' : 'Save team operations'}</button>
    </div>
  </section>;
}
