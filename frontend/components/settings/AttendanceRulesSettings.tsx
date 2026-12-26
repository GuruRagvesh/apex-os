'use client';

/**
 * Settings › Attendance & leave rules (HR and admins).
 *
 * The rulebook as a form. Saving makes a new dated version; earlier versions
 * stay, so every past cut can be explained. Days already in Apex change only
 * from "Apply to past days", which shows the result per person first.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Select, useConfirmDialog } from '@apex/shared-ui';
import { SettingsBox, btnOutline, btnPrimary } from './settings-ui';
import { attendanceRulesApi, attendanceRulesKeys, type AttendanceRuleSet, type RecalculationPreview, type RulesOverview } from '../hr-management/attendance/attendance-rules-api';
import { failText } from '../hr-management/attendance/leave-balances-api';

const inputCls = 'apex-input mt-1 w-full';
const CUTS = ['0', '1/6', '1/4', '1/3', '1/2', '2/3', '3/4', '1'];
const ORDERS: Array<[string, string]> = [
  ['CASUAL,EMERGENCY,SALARY', 'Casual, then emergency, then salary'],
  ['EMERGENCY,CASUAL,SALARY', 'Emergency, then casual, then salary'],
  ['CASUAL,SALARY', 'Casual, then salary'],
];
const dayText = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00.000Z`));

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-[14px] font-semibold text-[var(--text-primary)]">
      {label}
      {children}
      {hint && <span className="mt-1 block text-[12px] font-normal text-[var(--text-secondary)]">{hint}</span>}
    </label>
  );
}

export function AttendanceRulesSettings() {
  const q = useQuery({ queryKey: attendanceRulesKeys.overview(), queryFn: attendanceRulesApi.overview, retry: false });
  if (q.isPending) return <p className="apex-card p-5 text-sm" role="status">Loading the attendance and leave rules…</p>;
  if (q.isError) return <div className="apex-card p-5 text-sm" role="alert">{failText(q.error, 'The rules could not be loaded.')} <button type="button" className="underline" onClick={() => void q.refetch()}>Retry</button></div>;
  return (
    <div className="space-y-4">
      <RulesForm key={q.data.versions[0]?.id ?? 'first'} data={q.data} />
      {q.data.started && q.data.can.recalculate && <PastDays />}
      {q.data.versions.length > 0 && (
        <SettingsBox title="Earlier versions" tip="A version is never changed or removed, so every past cut can be explained.">
          <ul className="divide-y divide-[var(--border-subtle)] text-[14px]">
            {q.data.versions.map((v) => (
              <li key={v.id} className="py-2">
                <b>Version {v.version}</b> · from {dayText(v.effectiveFrom)}{q.data.current?.id === v.id ? ' · in use' : ''}
                <span className="block text-[12px] text-[var(--text-secondary)]">{v.reason} · {v.by}, {dayText(v.at.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        </SettingsBox>
      )}
    </div>
  );
}

function RulesForm({ data }: { data: RulesOverview }) {
  const client = useQueryClient();
  const saved = data.versions[0]?.rules ?? null;
  const [rules, setRules] = useState<AttendanceRuleSet>(saved ?? data.defaults);
  const [from, setFrom] = useState(data.suggestedStart);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = <K extends 'arrival' | 'hours' | 'cuts' | 'leave'>(group: K, change: Partial<AttendanceRuleSet[K]>) => setRules((r) => ({ ...r, [group]: { ...r[group], ...change } }));
  const time = (key: keyof AttendanceRuleSet['arrival'], label: string, hint: string) => (
    <Field label={label} hint={hint}><input type="time" required className={inputCls} value={rules.arrival[key]} onChange={(e) => set('arrival', { [key]: e.target.value })} /></Field>
  );
  // An empty box stays empty while typing; "required" stops it from being saved.
  const typed = (text: string, times = 1) => (text === '' ? ('' as unknown as number) : Math.round(Number(text) * times * 100) / 100);
  const days = (key: 'casualDays' | 'emergencyDays' | 'internMonthlyDays' | 'joinMonthCountsUntilDay', label: string, hint?: string, step = 0.5) => (
    <Field label={label} hint={hint}><input type="number" required min={0} max={365} step={step} className={inputCls} value={rules.leave[key]} onChange={(e) => set('leave', { [key]: typed(e.target.value) })} /></Field>
  );
  const hours = (key: keyof AttendanceRuleSet['hours'], label: string, hint: string) => (
    <Field label={`${label} (hours)`} hint={hint}><input type="number" required min={0} max={24} step={0.25} className={inputCls} value={(rules.hours[key] as unknown) === '' ? '' : rules.hours[key] / 60} onChange={(e) => set('hours', { [key]: typed(e.target.value, 60) })} /></Field>
  );
  const cut = (key: keyof AttendanceRuleSet['cuts'], label: string) => (
    <Field label={label}>
      <Select aria-label={label} triggerClassName={inputCls} value={rules.cuts[key]} onChange={(e) => set('cuts', { [key]: e.target.value })}>
        {[...new Set([...CUTS, rules.cuts[key]])].map((v) => <option key={v} value={v}>{v === '0' ? 'No cut' : v === '1' ? '1 day' : `${v} day`}</option>)}
      </Select>
    </Field>
  );
  const flag = (key: 'proRataCasual' | 'proRataEmergency', label: string) => (
    <label className="flex items-center gap-2 text-[14px] text-[var(--text-primary)]"><input type="checkbox" checked={rules.leave[key]} onChange={(e) => set('leave', { [key]: e.target.checked })} />{label}</label>
  );
  const changed = JSON.stringify(rules) !== JSON.stringify(saved);

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      const made = await attendanceRulesApi.save({ rules, effectiveFrom: from, reason: reason.trim() });
      toast.success(`Version ${made.version} saved`);
      await client.invalidateQueries({ queryKey: attendanceRulesKeys.all });
    } catch (e) {
      setErr(failText(e, 'The rules could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const grid = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-4';
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {!data.started && (
        <p role="status" className="rounded-[14px] border border-[var(--accent)] bg-[var(--accent-subtle)] p-4 text-[14px] text-[var(--text-primary)]">
          These rules are not in use yet. The boxes hold the confirmed rulebook. Check them and save to start.
        </p>
      )}
      <SettingsBox title="Arrival" tip="Each limit counts up to its last exact second.">
        <div className={grid}>
          {time('standardUntil', 'On time until', 'No cut')}
          {time('flexibleUntil', 'Flexible until', 'No cut when the hours are complete')}
          {time('lateUntil', 'Late until', 'Late cut')}
          {time('halfDayUntil', 'Half day until', 'Half-day cut; after this, half-day and late cut')}
        </div>
      </SettingsBox>
      <SettingsBox title="Hours in office" tip="Punch in to punch out, breaks included.">
        <div className={grid}>
          {hours('fullDay', 'Full day', 'Less than this: short-hours cut')}
          {hours('reducedAt', 'Reduced hours', 'This or less: reduced-hours cut')}
          {hours('wholeDayBelow', 'Whole day cut below', 'Less than this: 1 day')}
          {hours('secondHalf', 'Second half', 'Needed when the first half is missed')}
        </div>
      </SettingsBox>
      <SettingsBox title="Cuts" tip="Cuts on one day add up, never above the most for a day.">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cut('late', 'Late')}{cut('halfDay', 'Half day')}{cut('shortHours', 'Short hours')}{cut('reducedHours', 'Reduced hours')}{cut('absent', 'Absent')}{cut('dailyMaximum', 'Most for one day')}
        </div>
      </SettingsBox>
      <SettingsBox title="Leave for the year" tip={`The year runs from ${dayText(data.year.from)} to ${dayText(data.year.to)}.`}>
        <div className={grid}>
          {days('casualDays', 'Casual days')}
          {days('emergencyDays', 'Emergency days')}
          {days('internMonthlyDays', 'Intern days each month', 'Ends with the month')}
          {days('joinMonthCountsUntilDay', 'Joining month counts until day', 'Joined later: from the next month', 1)}
          <div className="sm:col-span-2">
            <Field label="Cuts are taken from">
              <Select aria-label="Cuts are taken from" triggerClassName={inputCls} value={rules.fundingOrder.join(',')} onChange={(e) => setRules((r) => ({ ...r, fundingOrder: e.target.value.split(',') as AttendanceRuleSet['fundingOrder'] }))}>
                {ORDERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </Select>
            </Field>
          </div>
          <div className="space-y-2 self-end sm:col-span-2">
            {flag('proRataCasual', 'New joiners get casual days for the months left')}
            {flag('proRataEmergency', 'New joiners get emergency days for the months left')}
          </div>
        </div>
      </SettingsBox>
      <SettingsBox title={data.started ? 'Save a new version' : 'Start the rules'}>
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <Field label="Start from"><input type="date" required className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Reason"><input required minLength={5} maxLength={500} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        {err && <p role="alert" className="mt-3 text-[14px] text-[#B91C1C]">{err}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {data.started && !changed && <span className="text-[12px] text-[var(--text-secondary)]">Nothing changed yet</span>}
          <button type="submit" className={btnPrimary} disabled={busy || (data.started && !changed) || reason.trim().length < 5}>{busy ? 'Saving…' : data.started ? 'Save new version' : 'Start these rules'}</button>
        </div>
      </SettingsBox>
    </form>
  );
}

type Line = { id: string; name: string; employeeId: string | null; preview?: RecalculationPreview; error?: string; done?: boolean };

/** The result per person first; then applied to the people whose days change. One person at a time, so progress is real. */
function PastDays() {
  const client = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const [lines, setLines] = useState<Line[]>([]);
  const [year, setYear] = useState(0);
  const [work, setWork] = useState<{ what: 'check' | 'apply'; at: number; of: number } | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const stop = useRef(false);
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);
  const changing = useMemo(() => lines.filter((l) => l.preview && l.preview.changedDays > 0 && !l.done), [lines]);
  const put = (id: string, over: Partial<Line>) => setLines((now) => now.map((l) => (l.id === id ? { ...l, ...over } : l)));

  const check = async () => {
    setErr('');
    try {
      const found = await attendanceRulesApi.people();
      setYear(found.year);
      setLines(found.people);
      for (const [i, p] of found.people.entries()) {
        if (stop.current) return;
        setWork({ what: 'check', at: i, of: found.people.length });
        try { put(p.id, { preview: await attendanceRulesApi.preview(p.id, found.year) }); } catch (e) { put(p.id, { error: failText(e, 'Could not be checked') }); }
      }
    } catch (e) {
      setErr(failText(e, 'The people could not be loaded. Try again.'));
    } finally {
      setWork(null);
    }
  };
  const apply = async () => {
    const days = changing.reduce((n, l) => n + l.preview!.changedDays, 0);
    if (!(await confirm({ title: 'Apply the rules to past days?', message: `${days} days of ${changing.length} people change, with their leave and salary cuts. Closed months stay as they are.`, confirmLabel: 'Apply' }))) return;
    for (const [i, l] of changing.entries()) {
      if (stop.current) return;
      setWork({ what: 'apply', at: i, of: changing.length });
      try { await attendanceRulesApi.recalculate(l.id, year); put(l.id, { done: true, error: undefined }); } catch (e) { put(l.id, { error: failText(e, 'Could not be changed') }); }
    }
    setWork(null);
    await client.invalidateQueries();
    toast.success('The rules were applied');
  };
  const td = 'py-2 pr-3 text-left align-top';

  return (
    <SettingsBox title="Apply to past days" tip="Shows each person's result first. Nothing changes until you apply. Months closed for payroll never change."
      right={<span className="flex flex-wrap gap-2">
        <button type="button" className={btnOutline} disabled={!!work} onClick={() => void check()}>{work?.what === 'check' ? `Checking ${work.at + 1} of ${work.of}…` : 'Check past days'}</button>
        {changing.length > 0 && <button type="button" className={btnPrimary} disabled={!!work} onClick={() => void apply()}>{work?.what === 'apply' ? `Applying ${work.at + 1} of ${work.of}…` : `Apply to ${changing.length} ${changing.length === 1 ? 'person' : 'people'}`}</button>}
      </span>}>
      {dialog}
      {err && <p role="alert" className="text-[14px] text-[#B91C1C]">{err}</p>}
      {lines.length === 0 ? <p className="text-[14px] text-[var(--text-secondary)]">Import the attendance sheet first, then check past days here.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-[14px]">
            <thead><tr className="text-[12px] text-[var(--text-secondary)]">{['Name', 'Days that change', 'Leave used', 'Cut from salary', 'Leave left', ''].map((h) => <th key={h} className={td}>{h}</th>)}</tr></thead>
            <tbody>
              {lines.map((l) => {
                const p = l.preview;
                return [
                  <tr key={l.id} className="border-t border-[var(--border-subtle)]">
                    <td className={td}><b>{l.name}</b><span className="block text-[12px] text-[var(--text-secondary)]">{l.employeeId ?? '—'}</span></td>
                    <td className={td}>{l.error ? <span role="alert" className="text-[#B91C1C]">{l.error}</span> : l.done ? 'Applied' : p ? p.changedDays : '…'}{p && p.closedDays > 0 && <span className="block text-[12px] text-[var(--text-secondary)]">{p.closedDays} in closed months</span>}</td>
                    <td className={td}>{p ? `${p.before.leave} → ${p.after.leave}` : ''}</td>
                    <td className={td}>{p ? `${p.before.salary} → ${p.after.salary}` : ''}</td>
                    <td className={td}>{p?.after.left ?? ''}</td>
                    <td className={td}>{p && p.days.length > 0 && <button type="button" className="text-[var(--accent)] hover:underline" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}>{open === l.id ? 'Hide days' : 'See days'}</button>}</td>
                  </tr>,
                  open === l.id && p && (
                    <tr key={`${l.id}-days`}><td colSpan={6} className="pb-3">
                      <ul className="max-h-[260px] space-y-1 overflow-y-auto rounded-[12px] bg-[var(--bg-secondary)] p-3 text-[12px]">
                        {p.days.map((d) => <li key={d.date}><b>{dayText(d.date)}</b> · cut {d.before} → {d.after}{d.reasons.length ? ` · ${d.reasons.map((x) => `${x.label} (${x.amount})`).join(' + ')}` : ''}</li>)}
                      </ul>
                    </td></tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
    </SettingsBox>
  );
}
