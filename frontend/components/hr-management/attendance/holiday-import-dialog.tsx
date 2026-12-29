'use client';

// Import holidays: HR's holiday list in the Apex template (or their own Excel or
// CSV). Picking a file reads it (nothing saved) and shows every date. Where Apex
// and the sheet differ, the right one is picked in a pop-up before anything can
// be imported, as for attendance and leave balances. Rows with a problem are
// listed with why and are never imported.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Select } from '@apex/shared-ui';
import { cx, fullDate, weekdayDate } from './attendance-ui';
import { ImportFormats } from '../../ui/import-formats';
import type { DataChoice } from './attendance-sheet-api';
import { ChooseSide } from './choose-side';
import { Box, Doubts, Tiles } from './leave-balance-import-dialog';
import { companyDay, companyTime, failText, saveBlob } from './leave-balances-api';
import { holidayImportApi, holidayImportKeys, type HolidayImportEntry, type HolidayLine, type HolidayReading, type HolidaySetup } from './holiday-import-api';

const holidays = (n: number) => `${n} ${n === 1 ? 'holiday' : 'holidays'}`;
const muted = { color: 'var(--muted)' } as const;
const EMPTY: HolidaySetup = { sides: {}, dateIsRight: [] };
const statusText = (optional: boolean) => (optional ? 'Optional Holiday' : 'Holiday');

function List({ title, lines, open, alert, action }: { title: string; lines: HolidayLine[]; open?: boolean; alert?: boolean; action?: (l: HolidayLine) => React.ReactNode }) {
  if (!lines.length) return null;
  const head = { textAlign: 'left', padding: '4px 8px 4px 0', fontSize: 12, fontWeight: 600, ...muted } as const;
  const cell = { padding: '7px 8px 7px 0', borderTop: '1px solid var(--line)', verticalAlign: 'top' } as const;
  return (
    <details open={open} style={{ border: `1px solid ${alert ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5, color: alert ? 'var(--alert)' : 'var(--text)' }}>{title} ({lines.length})</summary>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 6 }}>
        <thead><tr><th style={head}>Date</th><th style={head}>Occasion</th><th style={head}>{alert ? 'Problem' : 'Status'}</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td style={{ ...cell, whiteSpace: 'nowrap' }}>{l.date ? weekdayDate(l.date) : `Row ${l.row}`}</td>
              <td style={cell}>
                <b>{l.occasion || '—'}</b>
                {l.state === 'CHANGE' && l.before && <small style={{ display: 'block', ...muted }}>was {l.before.name}, {fullDate(l.before.date)}{l.before.optional ? ', optional' : ''}</small>}
              </td>
              <td style={cell}>{alert ? <>{l.problem}<small style={{ display: 'block', ...muted }}>{l.sheet}, row {l.row}</small>{action?.(l)}</> : l.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Earlier({ onUndone }: { onUndone: (msg: string) => void }) {
  const client = useQueryClient();
  const [asking, setAsking] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const q = useQuery({ queryKey: holidayImportKeys.imports, queryFn: holidayImportApi.imports, retry: false, meta: { persist: false } });
  if (q.isError) return <p role="alert" style={{ ...muted, margin: '10px 0 0', fontSize: 13 }}>{failText(q.error, 'Earlier imports could not be loaded.')}</p>;
  const made = q.data?.imports ?? [];
  if (!made.length) return null;
  const when = (iso: string) => `${fullDate(companyDay(iso))}, ${companyTime(iso)}`;
  const undo = async (x: HolidayImportEntry) => {
    setBusy(true);
    setErr('');
    try {
      const res = await holidayImportApi.undo(x.id);
      await client.invalidateQueries();
      onUndone(`Import undone: ${holidays(res.restored)} put back${res.kept ? `, ${res.kept} changed since kept` : ''}`);
    } catch (e) {
      setErr(failText(e, 'The import could not be undone. Nothing was changed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Earlier imports ({made.length})</summary>
      <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, maxHeight: 260, overflowY: 'auto' }}>
        {made.map((x) => (
          <li key={x.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'start' }}>
            <span style={{ minWidth: 0 }}>
              <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.fileName}</b>
              <span style={muted}>{when(x.at)} · {x.by}</span>
              <span style={{ display: 'block' }}>{x.added} added · {x.changed} changed</span>
              {x.undone && <span style={{ display: 'block', color: 'var(--alert)' }}>Undone {when(x.undone.at)} by {x.undone.by}{x.undone.kept ? ` · ${x.undone.kept} kept (changed since)` : ''}</span>}
              {asking === x.id && err && <span role="alert" style={{ display: 'block', color: 'var(--alert)' }}>{err}</span>}
            </span>
            {!x.undone && (asking === x.id ? (
              <span style={{ display: 'flex', gap: 8, flex: 'none' }}>
                <button type="button" className={cx('btn')} disabled={busy} onClick={() => setAsking('')}>Cancel</button>
                <button type="button" className={cx('btn', 'p', 'red')} disabled={busy} onClick={() => void undo(x)}>{busy ? 'Undoing…' : 'Undo import'}</button>
              </span>
            ) : <button type="button" className={cx('btn')} disabled={busy} onClick={() => { setErr(''); setAsking(x.id); }}>Undo</button>)}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function HolidayImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [setup, setSetup] = useState<HolidaySetup>(EMPTY);
  const [reading, setReading] = useState<HolidayReading | null>(null);
  const [busy, setBusy] = useState<'' | 'read' | 'import'>('');
  const [error, setError] = useState('');
  const [choosing, setChoosing] = useState(false);

  /** Reads the file with the choices made so far. Nothing is saved. */
  const read = async (f: File, next: HolidaySetup) => {
    setBusy('read');
    setError('');
    try {
      setReading(await holidayImportApi.read(f, next));
      setSetup(next);
      return true;
    } catch (e) {
      setError(failText(e, 'The file could not be read. Try again.'));
      return false;
    } finally {
      setBusy('');
    }
  };
  const choose = (picked?: File) => {
    if (!picked) return;
    setFile(picked);
    setReading(null);
    setChoosing(false);
    void read(picked, EMPTY);
  };
  const go = async () => {
    if (!file || !reading) return;
    setBusy('import');
    setError('');
    try {
      const res = await holidayImportApi.apply(file, setup);
      // Attendance, leave and the calendars all read the holidays.
      await client.invalidateQueries();
      onDone(`${holidays(res.saved)} saved`);
    } catch (e) {
      setError(failText(e, 'The holidays could not be saved. Nothing was changed.'));
      setBusy('');
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return;
      if (choosing) setChoosing(false);
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, choosing, onClose]);

  const of = (...states: HolidayLine['state'][]) => (reading?.lines ?? []).filter((l) => states.includes(l.state));
  const c = reading?.counts;
  const saves = c ? c.add + c.change : 0;
  const differ = (reading?.lines ?? []).filter((l) => l.before && l.state !== 'SAME');
  const what = (l: { date: string; name: string; optional: boolean }) => ({ title: l.name, note: `${weekdayDate(l.date)} · ${statusText(l.optional)}` });

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="holiday-import-title">
      <div className={cx('mbox')} style={{ width: 'min(760px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="holiday-import-title">Import holidays{reading?.years.length ? ` · ${reading.years.join(', ')}` : ''}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" disabled={busy === 'import'} onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')} style={{ maxHeight: 'calc(72vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>
          <ImportFormats busy={!!busy} onFail={setError} loadPrompts={holidayImportApi.importPrompts} download={async (f) => saveBlob(await holidayImportApi.template(f), `apex-holiday-template.${f}`)} buttonClass={cx('btn')} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 12, border: '2px dashed var(--line)', borderRadius: 12, padding: 16, cursor: 'pointer' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file ? file.name : 'Choose a file'}</b>
              <small style={muted}>{file ? 'Click to pick another' : 'Excel, CSV or JSON · up to 5 MB · for a PDF, copy a prompt above first'}</small>
            </span>
            <span className={cx('btn')} style={{ display: 'inline-flex', alignItems: 'center' }}>Browse</span>
            <input type="file" accept=".xlsx,.csv,.json" className="sr-only" aria-label="Holiday file" disabled={!!busy} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {!file && <Earlier onUndone={onDone} />}
          {busy === 'read' && !reading && <Box tone="busy">Reading the file…</Box>}
          {error && !choosing && <Box tone="bad"><b>{error}</b></Box>}

          {reading && c && (
            <>
              {reading.calendars.length > 1 && (
                <label style={{ display: 'block', fontSize: 12.5, marginTop: 12 }}>
                  <span style={{ display: 'block', marginBottom: 4, ...muted }}>Holiday calendar</span>
                  <Select aria-label="Holiday calendar" value={reading.calendar ?? ''} disabled={!!busy} onChange={(e) => void read(file!, { ...EMPTY, calendar: e.target.value })}>
                    {reading.calendars.map((x) => <option key={x.key} value={x.key}>{x.name} · {x.people} {x.people === 1 ? 'person' : 'people'}</option>)}
                  </Select>
                </label>
              )}
              {differ.length > 0 && (
                <div role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, border: `1px solid ${c.choose ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 12px', marginTop: 12, fontSize: 13 }}>
                  <span><b>{holidays(differ.length)} {differ.length === 1 ? 'is' : 'are'} different in Apex.</b>{c.choose ? ' Choose the correct one before you import.' : ` ${c.change} from the sheet, ${c.kept} from the system.`}</span>
                  <button type="button" className={cx('btn')} disabled={!!busy} onClick={() => setChoosing(true)}>{c.choose ? 'Choose' : 'Change'}</button>
                </div>
              )}
              <Tiles tiles={[{ label: 'New', n: c.add }, { label: 'Changed', n: c.change }, { label: 'Already in Apex', n: c.same + c.kept }, { label: 'Problems', n: c.problems, alert: true }]} />
              {saves > 0 && c.past > 0 && <p style={{ margin: '10px 0 0', fontSize: 12.5, ...muted }}>{c.past === 1 ? '1 date has' : `${c.past} dates have`} already passed. Attendance that is already stored for {c.past === 1 ? 'it' : 'them'} does not change by itself.</p>}
              <List title="Problems · not imported" lines={of('PROBLEM')} open alert action={(l) => l.canConfirmDate && <button type="button" className={cx('btn')} style={{ marginTop: 6, whiteSpace: 'nowrap' }} disabled={!!busy} aria-label={`The date is right: ${l.occasion}`} onClick={() => void read(file!, { ...setup, dateIsRight: [...setup.dateIsRight, l.id] })}>The date is right</button>} />
              <List title="New" lines={of('NEW')} open />
              <List title="Changed" lines={of('CHANGE')} open />
              <List title="Already in Apex" lines={of('SAME', 'KEPT')} open={saves === 0} />
              {reading.onlyInApex.length > 0 && (
                <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10, fontSize: 13 }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5 }}>In Apex but not in the sheet ({reading.onlyInApex.length}) · they stay</summary>
                  <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>{reading.onlyInApex.map((h) => <li key={h.id} style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>{weekdayDate(h.date)} · <b>{h.name}</b></li>)}</ul>
                </details>
              )}
              <Doubts issues={reading.issues} count={reading.issueCount} />
            </>
          )}
        </div>
        <div className={cx('mfoot')}>
          <span />
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy === 'import'} onClick={onClose}>Cancel</button>
            {c && c.choose > 0
              ? <button type="button" className={cx('btn', 'p')} disabled={!!busy} onClick={() => setChoosing(true)}>Choose for {holidays(c.choose)}</button>
              : <button type="button" className={cx('btn', 'p')} disabled={!!busy || !saves} onClick={() => void go()}>{busy === 'import' ? 'Saving…' : saves ? `Import ${holidays(saves)}` : reading ? 'Nothing to import' : 'Import'}</button>}
          </span>
        </div>
      </div>
      {choosing && reading && (
        <ChooseSide
          title={`${holidays(differ.length)} ${differ.length === 1 ? 'is' : 'are'} different in the system and the sheet`}
          hint="Click the correct one for each holiday. The other one is not used."
          allChosen="Every holiday is chosen"
          rows={differ.map((l) => ({
            id: l.id,
            name: l.occasion,
            detail: `Row ${l.row}`,
            system: what(l.before!),
            sheet: what({ date: l.date!, name: l.occasion, optional: l.status === 'Optional Holiday' }),
            chosenBefore: setup.sides[l.id],
          }))}
          busy={!!busy}
          error={error}
          onApply={(sides: Record<string, DataChoice>) => void read(file!, { ...setup, sides }).then((ok) => ok && setChoosing(false))}
          onBack={() => { setChoosing(false); setError(''); }}
        />
      )}
    </div>
  );
}
