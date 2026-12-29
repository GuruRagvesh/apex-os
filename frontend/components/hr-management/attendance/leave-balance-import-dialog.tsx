'use client';

// Import leave balance sheet: HR's sheet, any layout. Picking a file reads it
// (nothing saved) and shows, per person, the balance before and after. Where
// Apex already has a different balance for a person, HR picks the system or the
// sheet data in a pop-up before anything can be imported, as for attendance.
// HR fixes a column, the year, the counted-on day or a person, and Import saves
// every row that can be saved at once. Rows that cannot be saved are listed
// with why; none is dropped silently.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { cx, fullDate } from './attendance-ui';
import { ImportFormats } from '../../ui/import-formats';
import type { DataChoice } from './attendance-sheet-api';
import { ChooseSide } from './choose-side';
import { EarlierBalanceImports } from './leave-balance-history';
import { companyDay, daysText, failText, fyLabel, leaveBalanceKeys, leaveBalancesApi, setupOf, type BalanceField, type BalanceImportResult, type BalanceSetup, type BalanceSheetLine, type BalanceSheetReading } from './leave-balances-api';

const FIELD_LABEL: Record<BalanceField, string> = {
  employeeId: 'Employee ID',
  employeeName: 'Employee name',
  month: 'Month (one row per month)',
  date: 'Balance date',
  allowed: 'Leave given (days allowed for the year)',
  left: 'Leave left (balance)',
  used: 'Leave used (shown only)',
  note: 'Note',
  ignore: 'Not used',
};
const LEAVE_OUT = '__out__';

/** Where the balance already in Apex came from: "Sheet import, 08 Dec 2026, by Asha". */
const fromText = (l: BalanceSheetLine) => {
  const f = l.beforeFrom;
  if (!f) return 'In Apex now';
  return [f.source === 'SHEET' ? 'Sheet import' : 'Edited', f.at && fullDate(companyDay(f.at)), f.by && `by ${f.by}`].filter(Boolean).join(', ');
};

/** The sheet rows that keep the balance already in Apex. */
const keepOf = (sides: Record<string, DataChoice>) => Object.keys(sides).filter((row) => sides[row] === 'SYSTEM').map(Number);

function Box({ tone, children }: { tone: 'ok' | 'bad' | 'busy'; children: ReactNode }) {
  const colour = tone === 'bad' ? 'var(--alert)' : 'var(--accent)';
  return <div role={tone === 'bad' ? 'alert' : 'status'} style={{ border: `1px solid ${colour}`, borderRadius: 10, padding: '10px 12px', marginTop: 12, fontSize: 13 }}>{children}</div>;
}

function Tiles({ tiles }: { tiles: Array<{ label: string; n: number; alert?: boolean }> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))`, gap: 8, marginTop: 12 }}>
      {tiles.map((t) => (
        <div key={t.label} style={{ border: `1px solid ${t.alert && t.n ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 10px', opacity: t.n ? 1 : 0.6 }}>
          <small style={{ display: 'block', fontSize: 12, color: t.alert && t.n ? 'var(--alert)' : 'var(--muted)' }}>{t.label}</small>
          <b style={{ fontSize: 20, color: t.alert && t.n ? 'var(--alert)' : 'var(--text)' }}>{t.n}</b>
        </div>
      ))}
    </div>
  );
}

/** One sheet row: who, and the balance before → after. */
function ChangeRow({ l }: { l: BalanceSheetLine }) {
  return (
    <li style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, padding: '7px 0', borderTop: '1px solid var(--line)', fontSize: 13 }}>
      <span style={{ minWidth: 0 }}>
        <b>{l.name ?? l.sheetName}</b>
        {l.employeeId && <span style={{ color: 'var(--muted)' }}> · {l.employeeId}</span>}
        {l.how === 'picked' && <span style={{ color: 'var(--muted)' }}> · picked by you</span>}
        {l.note && <span style={{ color: 'var(--muted)' }}> · {l.note}</span>}
      </span>
      <span style={{ whiteSpace: 'nowrap' }}>
        <span style={{ color: 'var(--muted)' }}>{l.before}</span>
        {l.after && <> <span style={{ color: 'var(--muted)' }}>→</span> <b>{l.after}</b></>}
      </span>
    </li>
  );
}

/** What the AI that filled the template was unsure about: listed, never imported. */
function Doubts({ issues, count }: { issues: Array<{ sheet: string; row: string; problem: string }>; count: number }) {
  if (!count) return null;
  return (
    <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5 }}>Doubts the AI listed ({count}) · not imported; check them in the original sheet</summary>
      <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, fontSize: 13 }}>
        {issues.map((x, i) => <li key={i} style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>{[x.sheet, x.row && `row ${x.row}`].filter(Boolean).join(' ')}{x.problem ? `: ${x.problem}` : ''}</li>)}
      </ul>
    </details>
  );
}

function Group({ title, lines, open, alert, children }: { title: string; lines: BalanceSheetLine[]; open?: boolean; alert?: boolean; children?: (l: BalanceSheetLine) => ReactNode }) {
  if (!lines.length) return null;
  return (
    <details open={open} style={{ border: `1px solid ${alert ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5, color: alert ? 'var(--alert)' : 'var(--text)' }}>{title} ({lines.length})</summary>
      <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>
        {lines.map((l) => (children ? <li key={l.row} style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>{children(l)}</li> : <ChangeRow key={l.row} l={l} />))}
      </ul>
    </details>
  );
}

export function LeaveBalanceImportDialog({ years, onClose, onDone }: { years: number[]; onClose: () => void; onDone: (msg: string) => void }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<BalanceSheetReading | null>(null);
  const [picks, setPicks] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<'' | 'read' | 'import'>('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<BalanceImportResult | null>(null);
  /** Which side HR chose, per sheet row, for people whose balance in Apex differs. */
  const [sides, setSides] = useState<Record<string, DataChoice>>({});
  const [choosing, setChoosing] = useState(false);

  const read = async (f: File, setup?: BalanceSetup) => {
    setBusy('read');
    setError('');
    try {
      setReading(await leaveBalancesApi.read(f, setup));
      return true;
    } catch (e) {
      setError(failText(e, 'The sheet could not be read. Try again.'));
      return false;
    } finally {
      setBusy('');
    }
  };
  const choose = (picked?: File) => {
    setFile(picked ?? null);
    setReading(null);
    setPicks({});
    setSides({});
    setChoosing(false);
    if (picked) void read(picked);
  };
  /** Any change HR makes: read again with it, nothing saved. */
  const change = (patch: Partial<BalanceSetup>, nextPicks = picks, nextSides: Record<string, DataChoice> = {}) => {
    if (!file || !reading) return;
    setPicks(nextPicks);
    // Another column, year, month or day is another balance: the choices are asked again.
    setSides(nextSides);
    void read(file, setupOf(reading, nextPicks, { keep: keepOf(nextSides), ...patch }));
  };
  /** A person picked for one row: only that row's choice is asked again. */
  const pick = (l: BalanceSheetLine, value: string) => {
    const { [String(l.row)]: _gone, ...others } = sides;
    change({}, { ...picks, [String(l.row)]: value === LEAVE_OUT || value === '' ? null : value }, others);
  };
  const twoAnswers = reading && reading.missing.length === 0 ? reading.lines.filter((l) => l.twoAnswers) : [];
  const toChoose = twoAnswers.filter((l) => !sides[String(l.row)]).length;
  /** The choices are read back with the sheet, so the lists show what will really be saved. */
  const applySides = async (chosen: Record<string, DataChoice>) => {
    if (!file || !reading) return;
    if (!(await read(file, setupOf(reading, picks, { keep: keepOf(chosen) })))) return;
    setSides(chosen);
    setChoosing(false);
  };

  const go = async () => {
    if (!file || !reading || toChoose || noDate) return;
    setBusy('import');
    setError('');
    try {
      const res = await leaveBalancesApi.apply(file, setupOf(reading, picks, { keep: keepOf(sides) }));
      await client.invalidateQueries({ queryKey: leaveBalanceKeys.all });
      setResult(res);
    } catch (e) {
      setError(failText(e, 'The balances could not be saved. Nothing was changed.'));
    } finally {
      setBusy('');
    }
  };

  const doneText = (r: BalanceImportResult) => (r.alreadyImported ? 'This sheet was already imported. Nothing changed.' : `Leave balances updated for ${r.changed} ${r.changed === 1 ? 'person' : 'people'}`);
  const finish = () => (result ? onDone(doneText(result)) : onClose());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return;
      if (choosing) setChoosing(false);
      else finish();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  /** The sheet gives no counted-on day: HR picks it before anything can be imported. */
  const noDate = reading?.saves === 'LEFT_ON_DATE' && reading.dateFound === false;
  /** Rows carry a balance date (2026-11-30), not only a month (2026-11). */
  const byDay = reading?.ledger?.month.length === 10;
  const of = (s: BalanceSheetLine['status'], src = result?.lines ?? reading?.lines ?? []) => src.filter((l) => l.status === s);

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="lb-import-title">
      <div className={cx('mbox')} style={{ width: 'min(820px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="lb-import-title">{result ? 'Leave balances imported' : 'Import leave balance sheet'}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" disabled={busy === 'import'} onClick={finish}>×</button>
        </div>
        <div className={cx('bd')} style={{ maxHeight: 'calc(72vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>
          {result ? (
            <>
              {result.alreadyImported ? (
                <Box tone="ok">
                  <b>This exact sheet was already imported{result.importedAt ? ` on ${fullDate(companyDay(result.importedAt))}` : ''}{result.importedByName ? ` by ${result.importedByName}` : ''}.</b>
                  <span style={{ display: 'block', marginTop: 4, color: 'var(--muted)' }}>Nothing changed.</span>
                </Box>
              ) : (
                <Box tone="ok"><b>Balances updated for {result.changed} {result.changed === 1 ? 'person' : 'people'}.</b> Every page that shows leave balance uses them now.</Box>
              )}
              <Tiles tiles={[{ label: 'Updated', n: result.alreadyImported ? 0 : result.changed }, { label: 'Already the same', n: result.same }, ...(result.kept ? [{ label: 'Kept the system data', n: result.kept }] : []), { label: 'Not saved', n: result.problems, alert: true }]} />
              <Group title="Not saved" lines={of('PROBLEM')} open alert>{(l) => <ProblemText l={l} />}</Group>
              {!result.alreadyImported && <Group title="Updated" lines={of('CHANGE')} open />}
              <Group title="Kept the system data" lines={of('KEPT')} />
              <Group title="Already the same" lines={of('SAME')} />
            </>
          ) : (
            <>
              <ImportFormats busy={!!busy} onFail={setError} loadPrompts={leaveBalancesApi.importPrompts} download={leaveBalancesApi.downloadTemplate} buttonClass={cx('btn')} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 12, border: '2px dashed var(--line)', borderRadius: 12, padding: 16, cursor: 'pointer' }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file ? file.name : 'Choose a file'}</b>
                  <small style={{ color: 'var(--muted)' }}>{file ? 'Click to pick another' : 'Excel, CSV or JSON · any layout · up to 5 MB'}</small>
                </span>
                <span className={cx('btn')} style={{ display: 'inline-flex', alignItems: 'center' }}>Browse</span>
                <input ref={input} type="file" accept=".xlsx,.csv,.json" className="sr-only" aria-label="Leave balance file" disabled={!!busy} onChange={(e) => choose(e.target.files?.[0])} />
              </label>

              {!file && <EarlierBalanceImports onUndone={onDone} />}
              {busy === 'read' && <Box tone="busy">Reading the sheet…</Box>}
              {error && !choosing && <Box tone="bad"><b>{error}</b></Box>}

              {reading && (
                <>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12, alignItems: 'end' }}>
                    {reading.sheets.length > 1 && (
                      <label style={{ fontSize: 12.5 }}>
                        <span style={{ display: 'block', color: 'var(--muted)', marginBottom: 4 }}>Sheet</span>
                        <Select aria-label="Sheet" value={reading.sheet} onChange={(e) => change({ sheet: e.target.value, headerRow: undefined, columns: undefined })}>
                          {reading.sheets.map((s) => <option key={s.name} value={s.name}>{s.name} · {s.rows} rows</option>)}
                        </Select>
                      </label>
                    )}
                    <label style={{ fontSize: 12.5 }}>
                      <span style={{ display: 'block', color: 'var(--muted)', marginBottom: 4 }}>Financial year</span>
                      <Select aria-label="Financial year" value={String(reading.year)} onChange={(e) => change({ year: Number(e.target.value), asOfDate: undefined })}>
                        {[...new Set([...years, reading.year])].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}
                      </Select>
                    </label>
                    {reading.ledger && reading.ledger.months.length > 1 && (
                      <label style={{ fontSize: 12.5 }}>
                        <span style={{ display: 'block', color: 'var(--muted)', marginBottom: 4 }}>{byDay ? 'Balance date' : 'Month'}</span>
                        <Select aria-label={byDay ? 'Balance date' : 'Month'} value={reading.ledger.month} onChange={(e) => change({ month: e.target.value, year: undefined, asOfDate: undefined })}>
                          {reading.ledger.months.map((m, i) => <option key={m.month} value={m.month}>{m.label}{i === 0 ? ' (latest)' : ''}</option>)}
                        </Select>
                      </label>
                    )}
                    {reading.saves === 'LEFT_ON_DATE' && (
                      <label style={{ fontSize: 12.5 }}>
                        <span style={{ display: 'block', color: 'var(--muted)', marginBottom: 4 }}>Balance counted on</span>
                        <input type="date" aria-label="Balance counted on" className={cx('btn')} style={{ fontWeight: 400 }} min={reading.from} max={reading.to} value={noDate ? '' : reading.asOfDate} onChange={(e) => e.target.value && change({ asOfDate: e.target.value })} />
                      </label>
                    )}
                  </div>
                  {reading.ledger && reading.ledger.months.length > 1 && (
                    <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                      {byDay ? 'The sheet has several balance dates' : 'One row per person per month'}: Apex uses {reading.ledger.label}. The {reading.ledger.otherRows} rows of the other {reading.ledger.months.length - 1} {byDay ? 'dates' : 'months'} are not used.
                    </p>
                  )}
                  {noDate && (
                    <Box tone="bad"><b>The sheet does not say which day the balance was counted on.</b> Pick it under &quot;Balance counted on&quot; before you import.</Box>
                  )}
                  {!noDate && <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                    {reading.saves === 'LEFT_ON_DATE'
                      ? `Apex saves the days left on ${fullDate(reading.asOfDate)}; leave after that day counts against them.`
                      : 'Apex saves the days allowed for the whole year; leave in Apex counts against them.'}
                  </p>}

                  <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }} open={reading.missing.length > 0}>
                    <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5 }}>Columns ({reading.columns.filter((c) => c.field !== 'ignore').length} used of {reading.columns.length})</summary>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, fontSize: 13 }}>
                      <span style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>Headings on</span>
                      <Select aria-label="Row with the headings" value={reading.headerFound ? String(reading.headerRow) : ''} onChange={(e) => e.target.value && change({ headerRow: Number(e.target.value), columns: undefined, month: undefined, year: undefined, asOfDate: undefined })}>
                        {!reading.headerFound && <option value="">Pick the row…</option>}
                        {reading.topRows.map((r) => <option key={r.index} value={r.index}>Row {r.index + 1}: {r.text}</option>)}
                      </Select>
                    </label>
                    <table style={{ width: '100%', marginTop: 6, fontSize: 13, borderCollapse: 'collapse' }}>
                      <tbody>
                        {reading.columns.map((c) => (
                          <tr key={c.index} style={{ borderTop: '1px solid var(--line)' }}>
                            <td style={{ padding: '6px 0', fontWeight: 600 }}>{c.heading}</td>
                            <td style={{ padding: '6px 8px', color: 'var(--muted)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.samples.join(', ')}</td>
                            <td style={{ padding: '6px 0', width: 230 }}>
                              <Select aria-label={`What "${c.heading}" holds`} value={c.field} onChange={(e) => change({ columns: { ...Object.fromEntries(reading.columns.map((x) => [String(x.index), x.field])), [String(c.index)]: e.target.value as BalanceField } })}>
                                {(Object.keys(FIELD_LABEL) as BalanceField[]).map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                              </Select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>

                  {reading.missing.length > 0 && <Box tone="bad">{reading.missing.map((m) => <b key={m} style={{ display: 'block' }}>{m}</b>)}</Box>}

                  {reading.missing.length === 0 && (
                    <>
                      {reading.counts.change === 0 && reading.counts.problems === 0 && reading.counts.same > 0 && (
                        <Box tone="ok"><b>Nothing to import: every balance for {reading.ledger?.label ?? 'this sheet'} is already in Apex.</b></Box>
                      )}
                      {twoAnswers.length > 0 && (
                        <div role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, border: `1px solid ${toChoose ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 12px', marginTop: 12, fontSize: 13 }}>
                          <span><b>{twoAnswers.length} {twoAnswers.length === 1 ? 'person has' : 'people have'} a different balance in the system.</b>{toChoose ? ' Choose the correct one before you import.' : ` ${twoAnswers.length - of('KEPT').length} from the sheet, ${of('KEPT').length} from the system.`}</span>
                          <button type="button" className={cx('btn')} disabled={!!busy} onClick={() => setChoosing(true)}>{toChoose ? 'Choose' : 'Change'}</button>
                        </div>
                      )}
                      <Tiles tiles={[{ label: 'Will change', n: reading.counts.change }, { label: 'Already the same', n: reading.counts.same }, ...(reading.counts.kept ? [{ label: 'Kept the system data', n: reading.counts.kept }] : []), { label: 'Need you', n: reading.counts.problems, alert: true }]} />
                      <Group title="Need you" lines={of('PROBLEM')} open alert>
                        {(l) => (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 240px', gap: 10, alignItems: 'center', fontSize: 13 }}>
                            <ProblemText l={l} />
                            {(l.how === 'none' || l.how === 'ambiguous' || l.how === 'picked' || l.problem?.includes('more than one row')) && (l.sheetName || l.sheetId) && !/total line/i.test(l.problem ?? '') ? (
                              <SearchableSelect
                                aria-label={`Who is row ${l.row}`}
                                searchPlaceholder="Type a name…"
                                value={String(l.row) in picks ? picks[String(l.row)] ?? LEAVE_OUT : ''}
                                onChange={(e) => pick(l, e.target.value)}
                              >
                                <option value="">Pick who this is…</option>
                                <option value={LEAVE_OUT}>Leave this row out</option>
                                {(l.candidates.length ? l.candidates : reading.people).map((u) => <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` · ${u.employeeId}` : ''}</option>)}
                              </SearchableSelect>
                            ) : <span />}
                          </div>
                        )}
                      </Group>
                      <Group title="Will change" lines={of('CHANGE')} open={reading.counts.change <= 40} />
                      <Group title="Kept the system data" lines={of('KEPT')} />
                      <Group title="Already the same" lines={of('SAME')} />
                    </>
                  )}
                  <Doubts issues={reading.issues ?? []} count={reading.issueCount ?? 0} />
                </>
              )}
            </>
          )}
        </div>
        <div className={cx('mfoot')}>
          {result ? (
            <>
              <span />
              <button type="button" className={cx('btn', 'p')} onClick={finish}>Done</button>
            </>
          ) : (
            <>
              <span />
              <span style={{ display: 'flex', gap: 8 }}>
                <button type="button" className={cx('btn')} disabled={busy === 'import'} onClick={onClose}>Cancel</button>
                {toChoose > 0 ? <button type="button" className={cx('btn', 'p')} disabled={!!busy} onClick={() => setChoosing(true)}>Choose for {toChoose} {toChoose === 1 ? 'person' : 'people'}</button> : <button type="button" className={cx('btn', 'p')} disabled={!!busy || !reading || reading.missing.length > 0 || reading.counts.change === 0 || noDate} onClick={() => void go()}>
                  {busy === 'import' ? 'Saving…' : reading && reading.counts.change ? `Import ${reading.counts.change} ${reading.counts.change === 1 ? 'balance' : 'balances'}` : reading && reading.missing.length === 0 && reading.counts.problems === 0 && reading.counts.same > 0 ? 'Nothing to import' : 'Import'}
                </button>}
              </span>
            </>
          )}
        </div>
      </div>
      {choosing && reading && (
        <ChooseSide
          title={`${twoAnswers.length === 1 ? '1 person has' : `${twoAnswers.length} people have`} a different balance in the system and the sheet`}
          hint="Click the correct one for each person. The other one is not used."
          allChosen="Every person is chosen"
          rows={twoAnswers.map((l) => ({
            id: String(l.row),
            name: l.name ?? l.sheetName,
            detail: l.employeeId ?? `Row ${l.row}`,
            system: { title: l.before, note: fromText(l) },
            sheet: { title: l.after ?? '', note: `Row ${l.row} of ${reading.sheet}` },
            chosenBefore: sides[String(l.row)],
          }))}
          busy={!!busy}
          error={error}
          onApply={(chosen) => void applySides(chosen)}
          onBack={() => { setChoosing(false); setError(''); }}
        />
      )}
    </div>
  );
}

/** Row N · what the sheet says · why it cannot be saved. */
function ProblemText({ l }: { l: BalanceSheetLine }) {
  const values = [l.left !== null && !Number.isNaN(l.left) ? `${daysText(l.left)} left` : null, l.allowed !== null && !Number.isNaN(l.allowed) ? `${daysText(l.allowed)} allowed` : null].filter(Boolean).join(' · ');
  return (
    <span style={{ minWidth: 0 }}>
      <b>{l.sheetName || l.sheetId || `Row ${l.row}`}</b>
      <span style={{ color: 'var(--muted)' }}> · row {l.row}{values ? ` · ${values}` : ''}</span>
      <span style={{ display: 'block', color: 'var(--text)' }}>{l.problem}</span>
    </span>
  );
}
