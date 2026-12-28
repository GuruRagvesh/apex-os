'use client';

// Import sheet: HR's own attendance sheet, any layout. Pick a file and Apex
// reads it (nothing saved); fix any match that is wrong; Check rows stores the
// preview; Import applies the days that change. Every row of the sheet is
// shown: what is applied, what is already the same, what is kept but not
// applied (with why) and what has a problem.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SearchableSelect, Select, useConfirmDialog } from '@apex/shared-ui';
import { applyBatch, approveBatch, getBatch, getRows, listBatches, rePreviewBatch, type ImportRow } from '../../attendance/import-api';
import { BATCH_STATUS, displayStatus, displayTime, explainCode, type BatchStatus } from '../../attendance/import-presentation';
import { attendanceKeys } from './attendance-api';
import { sheetApi, setupOf, type CodeMeaning, type DataChoice, type DayChoice, type SheetField, type SheetLayout, type SheetReading, type SheetRowSource, type SheetSetup } from './attendance-sheet-api';
import { cx, dayMonth, fullDate } from './attendance-ui';
import { CHOICE_LABEL, DaysToDecide } from './days-to-decide';
import { TwoAnswers, type TwoAnswerRow } from './two-answers';
import { ImportFormats } from '../../ui/import-formats';
import { httpMessage } from '../http-error';

const FIELD_LABEL: Record<SheetField, string> = {
  employeeId: 'Employee ID',
  employeeName: 'Employee name',
  date: 'Date',
  status: 'Status / code',
  punchIn: 'Punch in',
  punchOut: 'Punch out',
  halfDay: 'Half-day session',
  leaveType: 'Leave type',
  reason: 'Remark',
  extra: 'Keep as extra information',
};
const MEANING_LABEL: Record<CodeMeaning, string> = {
  PRESENT: 'Present',
  ABSENT: 'Absent',
  HALF_DAY: 'Half day',
  LEAVE: 'Leave',
  LWP: 'Leave without pay',
  DAY_OFF: 'Weekly off / holiday (kept, not applied)',
  KEEP: 'Not in Apex (kept, not applied)',
};
const LAYOUT_LABEL: Record<SheetLayout, string> = {
  DAILY: 'One row per day',
  GRID: 'Month grid (a column per day)',
  SUMMARY: 'Monthly totals only',
};
/** Why a kept row is not applied (the server's KEPT_* codes). */
const KEPT_TEXT: Record<string, string> = {
  KEPT_CODE_NOT_IN_APEX: 'Code with no Apex status',
  KEPT_DAY_OFF: 'Weekly off or holiday',
  KEPT_NO_STATUS: 'No status or times',
  KEPT_NOT_A_DAY: 'Not a day (total or note)',
  KEPT_SECOND_PUNCH: 'Second punch, joined with the row above',
  KEPT_SUMMARY_ONLY: 'Monthly totals only',
  KEPT_DAY_NOT_IN_MONTH: 'Day not in that month',
  KEPT_NO_DAY_MARKED: 'No day marked',
  KEPT_SYSTEM_DATA: 'System data kept',
};

type Row = TwoAnswerRow & { sourceCells?: SheetRowSource | null };

/** The server's sentence for a refused call; the fallback only when no answer came back. */
const failText = (error: unknown, fallback: string): string => httpMessage(error) ?? fallback;

function Box({ tone, children }: { tone: 'ok' | 'bad' | 'busy'; children: ReactNode }) {
  const colour = tone === 'bad' ? 'var(--alert)' : 'var(--accent)';
  return <div role={tone === 'bad' ? 'alert' : 'status'} style={{ border: `1px solid ${colour}`, borderRadius: 10, padding: '10px 12px', marginTop: 12, fontSize: 13 }}>{children}</div>;
}

/** `picks`: holds drop-downs. No scroll box of its own then, which would cut off an open list; the pop-up scrolls instead. */
function Section({ title, count, open, alert, picks, children }: { title: string; count?: number; open?: boolean; alert?: boolean; picks?: boolean; children: ReactNode }) {
  return (
    <details open={open} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13, color: alert ? 'var(--alert)' : undefined }}>
        {title}{count !== undefined ? ` (${count})` : ''}
      </summary>
      <div style={{ marginTop: 8, fontSize: 12.5, ...(picks ? undefined : { maxHeight: 260, overflowY: 'auto' }) }}>{children}</div>
    </details>
  );
}

const cell: React.CSSProperties = { padding: '5px 8px 5px 0', verticalAlign: 'middle', borderTop: '1px solid var(--line)' };

/** "Line 12 · Asha Rao · 03 Nov" and the sheet's own cells, so nothing is hidden. */
function RowLine({ row, extra }: { row: Row; extra: ReactNode }) {
  const src = row.sourceCells;
  const line = src?.sheetRow ?? row.rowNumber;
  const who = row.rawName || row.rawEmployeeId || '';
  const date = row.businessDate ? dayMonth(row.businessDate.slice(0, 10)) : row.rawDate || '';
  const cells = src ? Object.entries(src.cells).map(([k, v]) => `${k}: ${v}`).join(' · ') : '';
  return (
    <li style={{ padding: '4px 0', borderTop: '1px solid var(--line)' }}>
      <b>Line {line}</b>{src?.column ? ` · column ${src.column}` : ''}{who ? ` · ${who}` : ''}{date ? ` · ${date}` : ''} · {extra}
      {src?.decision && <small style={{ display: 'block' }}>Sheet said {src.decision.sheetStatus || 'nothing'} · {src.decision.byName ? `${src.decision.byName} chose` : 'chosen'} {CHOICE_LABEL[src.decision.choice]}</small>}
      {src?.twoAnswers && <small style={{ display: 'block' }}>{src.twoAnswers.byName ?? 'HR'} chose the {src.twoAnswers.choice === 'SYSTEM' ? 'system' : 'sheet'} data</small>}
      {cells && <small style={{ display: 'block', color: 'var(--muted)' }}>{cells}</small>}
    </li>
  );
}

const proposedText = (r: Row) => {
  const times = r.proposedPunchIn || r.proposedPunchOut ? ` ${displayTime(r.proposedPunchIn)}–${displayTime(r.proposedPunchOut)}` : '';
  // No status: Apex's own punches, and the day is worked out from them.
  return `${r.proposedStatus ? displayStatus(r.proposedStatus) : 'System data'}${times}`;
};
const problemText = (code: string) =>
  code === 'EMPLOYEE_UNKNOWN' ? 'Not matched to anyone in Apex' : explainCode(code).message;

const dayCount = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Days the server could not save (a busy database): compared with today again, then only those are saved. */
const saveMissed = async (id: string) => {
  await rePreviewBatch(id);
  await approveBatch(id);
  return applyBatch(id);
};

/** Imports already made, with a way back. Shown until a file is picked. */
function EarlierImports({ onFail, onUndone }: { onFail: (m: string) => void; onUndone: (m: string) => void }) {
  const client = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const [busy, setBusy] = useState('');
  const q = useQuery({ queryKey: [...attendanceKeys.all, 'imports'], queryFn: () => listBatches(20), retry: false, meta: { persist: false } });
  const made = (Array.isArray(q.data) ? q.data : []).filter((b) => ['APPLIED', 'PARTIALLY_APPLIED', 'UNDONE'].includes(b.status));
  if (!made.length) return null;
  const undo = async (id: string, fileName: string, days: number) => {
    if (!(await confirm({ title: 'Undo this import?', message: `${days} days from ${fileName} go back to what they were. Days corrected after the import keep that correction.`, confirmLabel: 'Undo import', tone: 'danger' }))) return;
    setBusy(id);
    onFail('');
    try {
      const out = await sheetApi.undo(id);
      await client.invalidateQueries({ queryKey: attendanceKeys.all });
      onUndone(`${out.undone} days put back${out.keptLater ? ` · ${out.keptLater} kept a later correction` : ''}`);
    } catch (e) {
      onFail(failText(e, 'The import could not be undone. Try again.'));
    } finally {
      setBusy('');
    }
  };
  const again = async (id: string) => {
    setBusy(id);
    onFail('');
    try {
      const out = await saveMissed(id);
      const left = out.stale + out.failed;
      const text = `${dayCount(out.applied)} saved${left ? ` · ${left} still not saved` : ''}`;
      if (left) onFail(text);
      else onUndone(text);
    } catch (e) {
      onFail(failText(e, 'The missed days could not be saved. Try again.'));
    } finally {
      await client.invalidateQueries({ queryKey: attendanceKeys.all });
      setBusy('');
    }
  };
  return (
    <Section title="Earlier imports" count={made.length}>
      {dialog}
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {made.map((b) => (
          <li key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, borderTop: '1px solid var(--line)', padding: '6px 0' }}>
            <span><b>{b.fileName}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{[`${b.appliedRows} days`, b.status === 'PARTIALLY_APPLIED' && b.failedRows ? `${b.failedRows} not saved` : null, b.periodFrom && b.periodTo ? `${fullDate(b.periodFrom.slice(0, 10))} to ${fullDate(b.periodTo.slice(0, 10))}` : null, b.uploadedBy?.name, BATCH_STATUS[b.status as BatchStatus]?.label].filter(Boolean).join(' · ')}</small></span>
            {b.status === 'PARTIALLY_APPLIED' && b.failedRows > 0 && <button type="button" className={cx('btn')} disabled={!!busy} onClick={() => void again(b.id)}>{busy === b.id ? 'Working…' : 'Save missed days'}</button>}
            {b.status !== 'UNDONE' && <button type="button" className={cx('btn')} disabled={!!busy} onClick={() => void undo(b.id, b.fileName, b.appliedRows)}>{busy === b.id ? 'Undoing…' : 'Undo'}</button>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function AttendanceImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const client = useQueryClient();
  const box = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<SheetReading | null>(null);
  const [people, setPeople] = useState<Record<string, string | null>>({});
  const [days, setDays] = useState<Record<string, DayChoice>>({});
  const [busy, setBusy] = useState<'' | 'read' | 'check' | 'choose' | 'import' | 'cancel'>('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(0);
  const [batch, setBatch] = useState<{ id: string; rows: Row[]; setup: SheetSetup; chosen?: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && void close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const read = async (picked: File, setup?: Partial<SheetSetup>) => {
    setBusy('read');
    setErr('');
    try {
      setReading(await sheetApi.read(picked, setup));
    } catch (e) {
      setErr(failText(e, 'The sheet could not be read. Try again.'));
    } finally {
      setBusy('');
    }
  };

  const choose = (picked?: File) => {
    setFile(picked ?? null);
    setReading(null);
    setPeople({});
    setDays({});
    setBatch(null);
    if (picked) void read(picked);
  };

  /** Change one thing and read again (columns change which codes there are). */
  const change = (over: Partial<SheetSetup>) => {
    if (!file || !reading) return;
    // Row numbers belong to one sheet.
    if (over.sheet) setDays({});
    void read(file, { ...setupOf(reading, people), ...over });
  };

  const check = async () => {
    if (!file || !reading) return;
    setBusy('check');
    setErr('');
    try {
      const setup = setupOf(reading, people, days);
      const made = await sheetApi.upload(file, setup);
      const rows = (await getRows(made.id)) as Row[];
      setBatch({ id: made.id, rows, setup });
    } catch (e) {
      setErr(failText(e, 'The rows could not be checked. Try again.'));
    } finally {
      setBusy('');
    }
  };

  /** The days with two answers are settled before the preview shows what will be imported. */
  const applyChoices = async (choices: Record<string, DataChoice>) => {
    if (!batch) return;
    setBusy('choose');
    setErr('');
    try {
      await sheetApi.chooseData(batch.id, choices);
      setBatch({ ...batch, rows: (await getRows(batch.id)) as Row[], chosen: true });
    } catch (e) {
      setErr(failText(e, 'The choices could not be saved. Try again.'));
    } finally {
      setBusy('');
    }
  };
  /** Back to the sheet: the checked batch is cancelled, and Check rows makes a new one. */
  const back = async () => {
    if (!batch) return;
    setBusy('cancel');
    await sheetApi.cancel(batch.id).catch(() => {});
    setBatch(null);
    setErr('');
    setBusy('');
  };

  const go = async () => {
    if (!batch) return;
    setBusy('import');
    setErr('');
    setDone(0);
    // A whole year takes minutes: the server says how many days are in.
    const watch = window.setInterval(() => void getBatch(batch.id).then((b) => setDone(b.appliedRows ?? 0)).catch(() => {}), 5_000);
    try {
      await approveBatch(batch.id);
      const result = await applyBatch(batch.id);
      await client.invalidateQueries({ queryKey: attendanceKeys.all });
      const missed = result.stale + result.failed;
      if (!missed) return onDone(`Imported ${dayCount(result.applied)}`);
      // Stays open: a passing message was easy to miss, and the days looked imported.
      choose();
      setErr(result.applied
        ? `Imported ${dayCount(result.applied)}. ${dayCount(missed)} could not be saved. Press "Save missed days" under Earlier imports.`
        : 'No day could be saved. Choose the file and import it again.');
    } catch (e) {
      setErr(failText(e, 'The import did not finish. Try again.'));
    } finally {
      window.clearInterval(watch);
      setBusy('');
    }
  };

  /** A checked but not imported batch is cancelled, so it does not wait in the import list. */
  const close = async () => {
    if (busy) return;
    if (batch) {
      setBusy('cancel');
      await sheetApi.cancel(batch.id).catch(() => {});
      setBusy('');
    }
    onClose();
  };

  const rows = batch?.rows ?? [];
  const by = (c: string) => rows.filter((r) => r.classification === c);
  const toAdd = by('NEW');
  const toChange = by('CHANGE');
  const same = by('MATCH');
  const kept = by('KEPT');
  const problems = rows.filter((r) => r.classification === 'INVALID' || r.classification === 'CONFLICT');
  const differ = batch && !batch.chosen ? rows.filter((r) => r.twoAnswers) : [];
  const applying = toAdd.length + toChange.length;

  const toCheck = reading?.people.filter((p) => p.how === 'ambiguous' || p.how === 'none') ?? [];
  const matched = reading?.people.filter((p) => p.how !== 'ambiguous' && p.how !== 'none') ?? [];
  const extraColumns = reading?.columns.filter((c) => c.day === undefined && c.field === 'extra') ?? [];
  const otherSheets = reading?.sheets.filter((s) => s.name !== reading.sheet && s.rows > 0) ?? [];
  const pick = (key: string, userId: string) => {
    setPeople((now) => ({ ...now, [key]: userId || null }));
    setReading((now) => now && { ...now, people: now.people.map((p) => (p.key === key ? { ...p, userId: userId || null, how: userId ? 'picked' : 'none' } : p)) });
  };

  const toDecide = reading?.daysToDecide ?? [];
  const decide = (rows: number[], choice: DayChoice | null) => setDays((now) => {
    const next = { ...now };
    for (const row of rows) {
      if (choice) next[String(row)] = choice;
      else delete next[String(row)];
    }
    return next;
  });

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="att-import-title">
      <div className={cx('mbox')} ref={box} style={{ width: 'min(860px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')}><h3 id="att-import-title">Import attendance sheet</h3></div>
        <div className={cx('bd')} style={{ maxHeight: 'calc(72vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>
          {!batch && <ImportFormats busy={!!busy} onFail={setErr} loadPrompts={sheetApi.prompts} download={sheetApi.downloadTemplate} buttonClass={cx('btn')} />}
          {!batch && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 12, border: '2px dashed var(--line)', borderRadius: 12, padding: 16, cursor: 'pointer' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file ? file.name : 'Choose a file'}</b>
                <small style={{ color: 'var(--muted)' }}>{file ? 'Click to pick another' : 'Excel, CSV or JSON · up to 5 MB · any layout'}</small>
              </span>
              <span className={cx('btn')} style={{ display: 'inline-flex', alignItems: 'center' }}>Browse</span>
              <input type="file" accept=".xlsx,.csv,.json" className="sr-only" aria-label="Attendance file" disabled={!!busy} onChange={(e) => choose(e.target.files?.[0])} />
            </label>
          )}

          {!file && <EarlierImports onFail={setErr} onUndone={onDone} />}
          {busy === 'read' && <Box tone="busy">Reading the sheet…</Box>}
          {busy === 'check' && <Box tone="busy">Checking every row against Apex…</Box>}
          {err && !differ.length && <Box tone="bad"><b>{err}</b></Box>}

          {reading && !batch && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12, alignItems: 'end' }}>
                {reading.sheets.length > 1 && (
                  <label className={cx('fl')} style={{ margin: 0 }}>
                    Sheet
                    <Select aria-label="Sheet" value={reading.sheet} onChange={(e) => change({ sheet: e.target.value, columns: undefined, layout: undefined, codes: undefined })}>
                      {reading.sheets.map((s) => <option key={s.name} value={s.name}>{s.name} · {s.rows} rows</option>)}
                    </Select>
                  </label>
                )}
                <label className={cx('fl')} style={{ margin: 0 }}>
                  Layout
                  <Select aria-label="Layout" value={reading.layout} onChange={(e) => change({ layout: e.target.value as SheetLayout })}>
                    {(Object.keys(LAYOUT_LABEL) as SheetLayout[]).map((l) => <option key={l} value={l}>{LAYOUT_LABEL[l]}</option>)}
                  </Select>
                </label>
                {reading.layout === 'GRID' && (
                  <label className={cx('fl')} style={{ margin: 0 }}>
                    Month
                    <input type="month" aria-label="Month" value={reading.month ?? ''} onChange={(e) => e.target.value && change({ month: e.target.value })} style={{ display: 'block', marginTop: 5, border: '1px solid var(--line)', borderRadius: 8, padding: '6px 8px', font: 'inherit' }} />
                  </label>
                )}
                {reading.layout === 'DAILY' && (
                  <label className={cx('fl')} style={{ margin: 0 }}>
                    Dates written as
                    <Select aria-label="Date order" value={reading.dateOrder} onChange={(e) => change({ dateOrder: e.target.value as 'DMY' | 'MDY' })}>
                      <option value="DMY">Day / month / year</option>
                      <option value="MDY">Month / day / year</option>
                    </Select>
                  </label>
                )}
              </div>
              {reading.remembered && <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--muted)' }}>Matched the way you set up this layout last time.</p>}
              {reading.layout === 'SUMMARY' && <Box tone="busy">Totals only: rows are kept and shown, but no day can be changed from them.</Box>}

              <Section picks title="Columns" count={reading.columns.filter((c) => c.day === undefined).length} open>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <tbody>
                    {reading.columns.filter((c) => c.day === undefined).map((c) => (
                      <tr key={c.index}>
                        <td style={cell}><b>{c.header}</b></td>
                        <td style={{ ...cell, color: 'var(--muted)' }}>{c.samples.join(', ')}</td>
                        <td style={{ ...cell, width: 240 }}>
                          <Select aria-label={`${c.header} holds`} value={c.field} onChange={(e) => change({ columns: { ...setupOf(reading, people).columns, [String(c.index)]: e.target.value as SheetField } })}>
                            {(Object.keys(FIELD_LABEL) as SheetField[]).map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                          </Select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {reading.layout === 'GRID' && <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>{reading.columns.filter((c) => c.day !== undefined).length} day columns.</p>}
              </Section>

              {reading.codes.length > 0 && (
                <Section picks title="Codes" count={reading.codes.length} open>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {reading.codes.map((c) => (
                        <tr key={c.code}>
                          <td style={cell}><b>{c.code}</b></td>
                          <td style={{ ...cell, color: 'var(--muted)' }}>{c.count} times</td>
                          <td style={{ ...cell, width: 300 }}>
                            <Select aria-label={`${c.code} means`} value={c.meaning} onChange={(e) => change({ codes: { ...setupOf(reading, people).codes, [c.code]: e.target.value as CodeMeaning } })}>
                              {(Object.keys(MEANING_LABEL) as CodeMeaning[]).map((m) => <option key={m} value={m}>{MEANING_LABEL[m]}</option>)}
                            </Select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Section>
              )}

              {toDecide.length > 0 && (
                <Section picks title="Days to decide" count={toDecide.length} open alert>
                  <DaysToDecide days={toDecide} chosen={days} onChoose={decide} />
                </Section>
              )}

              {toCheck.length > 0 && (
                <Section picks title="People to check" count={toCheck.length} open alert>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {toCheck.map((person) => (
                        <tr key={person.key}>
                          <td style={cell}><b>{person.sheetName || person.sheetId}</b>{person.sheetName && person.sheetId ? ` · ${person.sheetId}` : ''}</td>
                          <td style={{ ...cell, color: 'var(--muted)' }}>{person.how === 'ambiguous' ? 'More than one match' : 'No match'} · {person.rows} rows</td>
                          <td style={{ ...cell, width: 280 }}>
                            <SearchableSelect align="right" aria-label={`Who is ${person.sheetName || person.sheetId}`} searchPlaceholder="Type a name…" value={person.userId ?? ''} onChange={(e) => pick(person.key, e.target.value)}>
                              <option value="">Not in Apex (rows kept, not applied)</option>
                              {(person.candidates.length ? person.candidates : reading.directory).map((u) => <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` · ${u.employeeId}` : ''}</option>)}
                            </SearchableSelect>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Section>
              )}
              {matched.length > 0 && (
                <Section picks title="People matched" count={matched.length}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {matched.map((person) => (
                        <tr key={person.key}>
                          <td style={cell}><b>{person.sheetName || person.sheetId}</b>{person.sheetName && person.sheetId ? ` · ${person.sheetId}` : ''}</td>
                          <td style={{ ...cell, color: 'var(--muted)' }}>{person.how === 'id' ? 'By Employee ID' : person.how === 'name' ? 'By name' : 'Picked'} · {person.rows} rows</td>
                          <td style={{ ...cell, width: 280 }}>
                            <SearchableSelect align="right" aria-label={`Who is ${person.sheetName || person.sheetId}`} searchPlaceholder="Type a name…" value={person.userId ?? ''} onChange={(e) => pick(person.key, e.target.value)}>
                              <option value="">Not in Apex (rows kept, not applied)</option>
                              {reading.directory.map((u) => <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` · ${u.employeeId}` : ''}</option>)}
                            </SearchableSelect>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Section>
              )}
              {otherSheets.length > 0 && (
                <Section title="Other sheets in this file (not read)" count={otherSheets.length}>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>{otherSheets.map((s) => <li key={s.name}>{s.name} · {s.rows} rows</li>)}</ul>
                </Section>
              )}
              {(reading.issueCount ?? 0) > 0 && (
                <Section title="Doubts the AI listed · not imported; check them in the original sheet" count={reading.issueCount}>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>{(reading.issues ?? []).map((x, i) => <li key={i}>{[x.sheet, x.row && `row ${x.row}`].filter(Boolean).join(' ')}{x.problem ? `: ${x.problem}` : ''}</li>)}</ul>
                </Section>
              )}
            </>
          )}

          {batch && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8, marginTop: 4 }}>
                {[
                  ['To add', toAdd.length],
                  ['To change', toChange.length],
                  ['Already the same', same.length],
                  ['Kept, not applied', kept.length],
                  ['Problems', problems.length],
                ].map(([label, n]) => (
                  <div key={label} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px' }}>
                    <small style={{ display: 'block', color: 'var(--muted)', fontSize: 12 }}>{label}</small>
                    <b style={{ fontSize: 20 }}>{n}</b>
                  </div>
                ))}
              </div>
              {extraColumns.length > 0 && (
                <p style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                  Extra columns kept on every row: {extraColumns.map((c) => c.header).join(', ')}
                </p>
              )}
              {toAdd.length > 0 && (
                <Section title="To add" count={toAdd.length}>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{toAdd.map((r) => <RowLine key={r.id} row={r} extra={proposedText(r)} />)}</ul>
                </Section>
              )}
              {toChange.length > 0 && (
                <Section title="To change" count={toChange.length}>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{toChange.map((r) => <RowLine key={r.id} row={r} extra={<>{displayStatus(r.currentStatus)} → {proposedText(r)}</>} />)}</ul>
                </Section>
              )}
              {same.length > 0 && (
                <Section title="Already the same" count={same.length}>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{same.map((r) => <RowLine key={r.id} row={r} extra={proposedText(r)} />)}</ul>
                </Section>
              )}
              {kept.length > 0 && (
                <Section title="Kept, not applied" count={kept.length}>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                    {kept.map((r) => <RowLine key={r.id} row={r} extra={<>{r.messages.map((m) => KEPT_TEXT[m] ?? m).join(', ')}{(r as Row & { rawStatus?: string | null }).rawStatus ? ` · "${(r as Row & { rawStatus?: string | null }).rawStatus}"` : ''}</>} />)}
                  </ul>
                </Section>
              )}
              {problems.length > 0 && (
                <Section title="Problems (not applied)" count={problems.length} alert open={applying === 0}>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{problems.map((r) => <RowLine key={r.id} row={r} extra={<span style={{ color: 'var(--alert)' }}>{r.messages.map(problemText).join(' · ')}</span>} />)}</ul>
                </Section>
              )}
              {applying === 0 && <Box tone="busy">Nothing in this sheet changes Apex.</Box>}
            </>
          )}
        </div>
        <div className={cx('mfoot')}>
          <span />
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={!!busy} onClick={() => void close()}>Cancel</button>
            {!batch ? (
              <button type="button" className={cx('btn', 'p')} disabled={!!busy || !reading} onClick={() => void check()}>{busy === 'check' ? 'Checking…' : 'Check rows'}</button>
            ) : (
              <button type="button" className={cx('btn', 'p')} disabled={!!busy || applying === 0} onClick={() => void go()}>{busy === 'import' ? (done > 0 ? `Importing… ${done} of ${applying}` : 'Importing…') : `Import ${applying} ${applying === 1 ? 'day' : 'days'}`}</button>
            )}
          </span>
        </div>
      </div>
      {differ.length > 0 && <TwoAnswers key={batch!.id} rows={differ} busy={!!busy} error={err} onApply={(choices) => void applyChoices(choices)} onBack={() => void back()} />}
    </div>
  );
}
