'use client';

// Export sheet: attendance and leave balances as files. The filters narrow
// every file; left alone, they mean this month (or the month on the screen) and
// everyone. Files come one by one, or together in one zip.
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CreatedRangeFilter, MultiSelect, SearchableSelect, Select, serializeDateRanges, type PickedDateRange } from '@apex/shared-ui';
import { cx, addDays, fullDate } from './attendance-ui';
import { addMonths } from '../people/people-range';
import { blobMessage, exportApi, MAX_PEOPLE, type ExportData, type ExportFormat } from './export-api';

const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'last7', label: 'Last 7 days' },
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
];
const DATA: Array<{ key: ExportData; title: string; text: string }> = [
  { key: 'attendance', title: 'Attendance data', text: 'Status, punch times and work time for each day' },
  { key: 'leave', title: 'Leave balance data', text: 'Leave given, used and left, for the financial year of the dates' },
];
const FORMATS: Array<{ key: ExportFormat; label: string }> = [{ key: 'xlsx', label: 'Excel' }, { key: 'csv', label: 'CSV' }, { key: 'json', label: 'JSON' }];

const monthEnd = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1);
/** A quick choice as dates. Nothing is ever asked for after today. */
export function presetRange(id: string, today: string): PickedDateRange {
  const month = today.slice(0, 7);
  if (id === 'today') return { from: today, to: today };
  if (id === 'last7') return { from: addDays(today, -6), to: today };
  if (id === 'lastMonth') return { from: `${addMonths(month, -1)}-01`, to: monthEnd(addMonths(month, -1)) };
  return { from: `${month}-01`, to: today };
}

const toggle = <T,>(list: T[], item: T, order: T[]) => order.filter((x) => (x === item ? !list.includes(x) : list.includes(x)));
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function ExportDialog({ today, month, departments, types, company, onClose, onDone }: {
  today: string;
  /** The month on the screen: the dates to start with. */
  month: string;
  departments: Array<{ id: string; label: string }>;
  types: Array<{ key: string; label: string }>;
  /** HR and admins: leave balances too. Team leads and managers export their team's attendance. */
  company: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [ranges, setRanges] = useState<PickedDateRange[]>(() => (month === today.slice(0, 7) ? [] : [{ from: `${month}-01`, to: monthEnd(month) }]));
  const [preset, setPreset] = useState('month');
  const [departmentId, setDepartmentId] = useState('');
  const [type, setType] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [data, setData] = useState<ExportData[]>(['attendance']);
  const [formats, setFormats] = useState<ExportFormat[]>(['xlsx']);
  const [zip, setZip] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const q = useQuery({ queryKey: ['hr-analytics', 'export', 'people'], queryFn: exportApi.people, retry: false, staleTime: 60_000, meta: { persist: false } });

  useEffect(() => {
    // An open filter list closes itself first.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && !document.querySelector('[data-dropdown-panel], [role="listbox"]') && onClose();
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);

  const matching = useMemo(() => (q.data?.people ?? []).filter((p) => (!departmentId || p.departmentId === departmentId) && (!type || p.type === type)), [q.data, departmentId, type]);
  // A person outside the department or type just picked is no longer asked for.
  const chosen = people.filter((id) => matching.some((p) => p.id === id));
  const dates = ranges.length ? ranges : [presetRange(preset, today)];
  const from = dates.reduce((a, r) => (r.from < a ? r.from : a), dates[0].from);
  const last = dates.reduce((a, r) => (r.to > a ? r.to : a), dates[0].to);
  const to = last > today ? today : last;
  const files = data.length * formats.length;
  const who = chosen.length ? `${chosen.length} ${chosen.length === 1 ? 'person' : 'people'}` : departmentId || type ? 'Everyone in these filters' : company ? 'All people' : 'Your whole team';
  const tooMany = chosen.length > MAX_PEOPLE;

  const go = async () => {
    setError('');
    const filters = { dateRanges: serializeDateRanges(dates), departmentId, type, people: chosen };
    const when = from === to ? from : `${from}-to-${to}`;
    let done = 0;
    try {
      if (zip) {
        setBusy('Preparing the zip…');
        await exportApi.download(filters, data, formats, true, when);
        done = 1;
      } else {
        for (const d of data) {
          for (const f of formats) {
            setBusy(files > 1 ? `Downloading ${done + 1} of ${files}…` : 'Downloading…');
            // Browsers drop a download that starts on top of the one before.
            if (done) await pause(400);
            // Leave balances are the figures of today, whatever days were picked.
            await exportApi.download(filters, [d], [f], false, d === 'leave' ? today : when);
            done += 1;
          }
        }
      }
      onDone(zip ? 'Zip downloaded' : done === 1 ? 'File downloaded' : `${done} files downloaded`);
    } catch (e) {
      const why = (await blobMessage(e)) ?? 'The download did not work. Try again.';
      setError(done ? `${why} ${done} of ${files} files were downloaded.` : why);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="export-title">
      {/* Not cut off at the edge: the date and person lists open over it. */}
      <div className={cx('mbox', 'exp')} style={{ width: 'min(680px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="export-title">Export sheet</h3>
          <button type="button" className={cx('ib')} aria-label="Close" disabled={!!busy} onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')}>
          <fieldset disabled={!!busy}>
            <legend>Filters</legend>
            <div className={cx('expF')}>
              <CreatedRangeFilter
                subject="the export by date"
                ranges={ranges}
                onApply={(next) => { setRanges(next); if (!next.length) setPreset('month'); }}
                presets={PRESETS}
                activePreset={preset}
                onPreset={(id) => { setRanges([]); setPreset(id); }}
              />
              <div>
                <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                  <option value="">All departments</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </SearchableSelect>
              </div>
              <div>
                <Select aria-label="Employment type" value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="">All employment types</option>
                  {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </Select>
              </div>
            </div>
            <MultiSelect
              label="Person"
              placeholder={q.isError ? 'The people could not be loaded' : q.isLoading ? 'Loading people…' : company ? 'All people' : 'Your whole team'}
              disabled={!q.data || !!busy}
              value={chosen}
              onChange={setPeople}
              options={matching.map((p) => ({ value: p.id, label: p.name, sublabel: [p.employeeId, p.left ? 'left' : null].filter(Boolean).join(' · ') || undefined }))}
            />
          </fieldset>

          <fieldset disabled={!!busy}>
            <legend>Data to export</legend>
            <div className={cx('expD')}>
              {DATA.filter((d) => d.key !== 'leave' || company).map((d) => (
                <label key={d.key} className={cx(data.includes(d.key) && 'on')}>
                  <input type="checkbox" checked={data.includes(d.key)} onChange={() => setData((now) => toggle(now, d.key, ['attendance', 'leave']))} />
                  <span><b>{d.title}</b><small>{d.text}</small></span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset disabled={!!busy}>
            <legend>Download as</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              <div className={cx('tg')} role="group" aria-label="Files or zip">
                <button type="button" className={cx(!zip && 'on')} aria-pressed={!zip} onClick={() => setZip(false)}>Separate files</button>
                <button type="button" className={cx(zip && 'on')} aria-pressed={zip} onClick={() => setZip(true)}>One zip file</button>
              </div>
              <div className={cx('expK')} role="group" aria-label="File type">
                {FORMATS.map((f) => (
                  <label key={f.key}><input type="checkbox" checked={formats.includes(f.key)} onChange={() => setFormats((now) => toggle(now, f.key, ['xlsx', 'csv', 'json']))} />{f.label}</label>
                ))}
              </div>
            </div>
          </fieldset>
          {error && <p role="alert" style={{ margin: '12px 0 0', color: 'var(--alert)', fontSize: 13 }}><b>{error}</b></p>}
        </div>
        <div className={cx('mfoot')}>
          <span role="status" style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            {busy || (!data.length ? 'Choose the data to export' : !formats.length ? 'Choose a file type' : tooMany ? `Choose at most ${MAX_PEOPLE} people, or a department` : `${who} · ${from === to ? fullDate(from) : `${fullDate(from)} to ${fullDate(to)}`}${dates.length > 1 ? ` (${dates.length} date ranges)` : ''}`)}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={!!busy} onClick={onClose}>Cancel</button>
            <button type="button" className={cx('btn', 'p')} disabled={!!busy || !files || tooMany} onClick={() => void go()}>{zip ? 'Download zip' : files > 1 ? `Download ${files} files` : 'Download'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
