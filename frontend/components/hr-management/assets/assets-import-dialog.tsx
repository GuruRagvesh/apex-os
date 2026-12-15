'use client';

// Import sheet: HR's asset workbook, read by the same server import as
// Inventory Management (POST /assets/import/analyze, then /assets/import).
// Picking a file checks it straight away and nothing is saved until Import.
// The window says, per asset and person, what will be given out, returned,
// updated or needs HR, and after Import shows what was actually saved.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { assetsApi, type ImportFormat, type WorkbookAnalysis, type WorkbookAssignments, type WorkbookImportResult, type WorkbookItem } from './assets-api';
import { Dialog, cx } from './assets-ui';

/** The sheet kind the server read each sheet as (its SHEETS names), in HR's words. */
const SHEET_KIND: Record<string, string> = {
  'ASSET MASTER SHEET': 'Asset list',
  'ASSET ALLOCATION SHEET': 'Who has what',
  'NEW LAPTOP LIST': 'New laptops',
  'RENT SHEET': 'Rent',
  'RECHARGE SHEET': 'SIM recharges',
  'LIST OF ASSETS': 'Asset types',
  'REPAIR LAPTOP LIST': 'Repairs',
};

/** The server's message for a refused import: its first listed errors, else its message. */
export function importFailure(error: unknown): { message: string; errors: string[] } {
  const payload = (error as { response?: { data?: unknown } })?.response?.data ?? error;
  const body = payload as { message?: unknown; errors?: unknown } | undefined;
  const inner = body?.message as { message?: unknown; errors?: unknown } | string | undefined;
  const errors = Array.isArray(body?.errors) ? body!.errors as string[] : typeof inner === 'object' && Array.isArray(inner?.errors) ? inner!.errors as string[] : [];
  const message = typeof inner === 'string' ? inner : typeof inner?.message === 'string' ? inner.message : 'The workbook could not be imported. Try again.';
  return { message, errors };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-09-30 (alone or inside a sentence) -> 30 Sep 2026. */
export const niceDates = (t: string) => t.replace(/\b(\d{4})-(\d{2})-(\d{2})(T[\d:.]+Z)?\b/g, (_m, y, mo, d) => `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}`);

/** Older text lines ("L-30 · Name: message") as items, for a server without `items`. */
function itemsOf(a: WorkbookAssignments): WorkbookItem[] {
  if (a.items) return a.items;
  const split = (kind: WorkbookItem['kind']) => (line: string): WorkbookItem => {
    const m = /^(\S+)(?: · ([^:]+))?: (.*)$/.exec(line);
    return m ? { kind, code: m[1], person: m[2] ?? null, text: niceDates(m[3]) } : { kind, code: '', person: null, text: niceDates(line) };
  };
  return [
    ...a.checkWithHr.map(split('CHECK')),
    ...a.changes.map(split('UPDATED')),
    ...a.keptApexChanges.map(split('KEPT')),
    ...a.skippedAssets.map(split('SKIPPED')),
    ...(a.datesToCheck ?? []).map(split('DATES')),
  ];
}

const GROUPS: Array<{ kind: WorkbookItem['kind']; title: string }> = [
  { kind: 'GIVEN', title: 'Given out' },
  { kind: 'RETURNED', title: 'Returned' },
  { kind: 'UPDATED', title: 'Details updated' },
  { kind: 'STATUS', title: 'Asset status changed' },
];

function Code({ code }: { code: string }) {
  if (!code) return <span />;
  return (
    <span style={{ display: 'inline-block', minWidth: 52, textAlign: 'center', padding: '2px 8px', borderRadius: 6, border: '1px solid var(--line)', background: '#f1f7f4', color: 'var(--s1)', fontWeight: 700, fontSize: 12.5 }}>
      {code}
    </span>
  );
}

/** One asset and person: what happens, and each changed detail as before → after. */
function ItemRow({ item, alert }: { item: WorkbookItem; alert?: boolean }) {
  return (
    <li style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: 10, padding: '8px 0', borderTop: '1px solid var(--line)', alignItems: 'start' }}>
      <Code code={item.code} />
      <div style={{ minWidth: 0 }}>
        {item.person && <b style={{ display: 'block', fontSize: 13.5, color: 'var(--text)' }}>{item.person}</b>}
        {(!item.fields?.length || item.kind === 'RETURNED') && (
          <span style={{ display: 'block', fontSize: 13, lineHeight: 1.5, color: alert ? 'var(--text)' : 'var(--muted)' }}>{niceDates(item.text)}</span>
        )}
        {item.fields?.map((f) => (
          <span key={f.label} style={{ display: 'block', fontSize: 13, lineHeight: 1.6 }}>
            <span style={{ color: 'var(--muted)' }}>{f.label}: </span>
            <span style={{ color: 'var(--muted)', textDecoration: f.before === '—' ? 'none' : 'line-through' }}>{f.before}</span>
            <span style={{ color: 'var(--muted)' }}> → </span>
            <b>{f.after}</b>
          </span>
        ))}
      </div>
    </li>
  );
}

function Group({ title, items, open, alert }: { title: string; items: WorkbookItem[]; open?: boolean; alert?: boolean }) {
  if (!items.length) return null;
  return (
    <details open={open} style={{ border: `1px solid ${alert ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13.5, color: alert ? 'var(--alert)' : 'var(--text)' }}>{title} ({items.length})</summary>
      <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>
        {items.map((item, i) => <ItemRow key={`${item.code}-${item.person}-${i}`} item={item} alert={alert} />)}
      </ul>
    </details>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>{title} ({items.length})</summary>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.6, color: 'var(--muted)' }}>
        {items.map((item, i) => <li key={i}>{niceDates(item)}</li>)}
      </ul>
    </details>
  );
}

function Tiles({ tiles }: { tiles: Array<{ label: string; n: number; alert?: boolean }> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${tiles.length <= 6 ? tiles.length : 4}, minmax(0, 1fr))`, gap: 8, marginTop: 8 }}>
      {tiles.map((t) => (
        <div key={t.label} style={{ border: `1px solid ${t.alert && t.n ? 'var(--alert)' : 'var(--line)'}`, borderRadius: 10, padding: '8px 10px', opacity: t.n ? 1 : 0.6 }}>
          <small style={{ display: 'block', fontSize: 12, color: t.alert && t.n ? 'var(--alert)' : 'var(--muted)' }}>{t.label}</small>
          <b style={{ fontSize: 20, color: t.alert && t.n ? 'var(--alert)' : 'var(--text)' }}>{t.n}</b>
        </div>
      ))}
    </div>
  );
}

const named = (list: Record<string, number> = {}) => Object.entries(list).map(([name, rows]) => `${name} · ${rows} ${rows === 1 ? 'row' : 'rows'}`);

/** Who has what: counts, then Check with HR, then every change by asset and person. */
function Assignments({ a, done }: { a: WorkbookAssignments; done?: boolean }) {
  const items = itemsOf(a);
  const of = (kind: WorkbookItem['kind']) => items.filter((i) => i.kind === kind);
  const changes = GROUPS.reduce((n, g) => n + of(g.kind).length, 0);
  return (
    <section style={{ marginTop: 16 }}>
      <b style={{ fontSize: 14 }}>Who has what</b>
      <Tiles
        tiles={[
          { label: done ? 'Given out' : 'To give out', n: a.items ? of('GIVEN').length : a.created },
          { label: done ? 'Returned' : 'To return', n: a.items ? of('RETURNED').length : a.closed },
          { label: done ? 'Updated' : 'To update', n: a.items ? of('UPDATED').length : a.updated },
          { label: 'Status changes', n: a.statusChanged },
          { label: 'Already the same', n: a.unchanged },
          { label: 'Check with HR', n: of('CHECK').length, alert: true },
        ]}
      />
      {changes === 0 && <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--muted)' }}>{done ? 'Nothing changed: Apex already matched the sheet.' : 'Nothing will change: Apex already matches the sheet.'}</p>}

      <Group title="Check with HR" items={of('CHECK')} open alert />
      {GROUPS.map((g) => <Group key={g.kind} title={g.title} items={of(g.kind)} open={changes <= 30} />)}
      <Group title="Kept as Apex has them" items={of('KEPT')} />
      <Group title="Not changed: on an open asset form" items={of('SKIPPED')} />
      <Group title="Dates to check (joining / leaving)" items={of('DATES')} />
      <List title="Employee IDs not in Apex" items={named(a.employeeIdsNotInApex)} />
      <List title="Names not in Apex" items={named(a.namesNotInApex)} />
      <List title="Names that match more than one account" items={named(a.ambiguousNames)} />
      <List title="New assets" items={a.newAssets} />
      <List title="Notes about the sheet" items={a.notes} />
    </section>
  );
}

const SAVED: Array<[string, string]> = [
  ['assets', 'Assets saved'],
  ['allocations', 'Who-has-what changes'],
  ['rentals', 'Rent months'],
  ['mobileSubscriptions', 'SIM numbers'],
  ['recharges', 'Recharges'],
  ['repairs', 'Repairs'],
  ['assetTypes', 'Asset types'],
];

function Result({ result }: { result: WorkbookImportResult }) {
  if (result.alreadyImported) {
    const when = result.importedAt ? niceDates(String(result.importedAt).slice(0, 10)) : '';
    return (
      <Box tone="ok">
        <b>This exact file was already imported{when ? ` on ${when}` : ''}{result.importedByName ? ` by ${result.importedByName}` : ''}.</b>
        <span style={{ display: 'block', marginTop: 4, color: 'var(--muted)' }}>Nothing was changed. To bring in new data, upload the updated workbook.</span>
      </Box>
    );
  }
  const s = result.summary ?? {};
  return (
    <>
      <Box tone="ok"><b>Import finished.</b></Box>
      <Tiles tiles={SAVED.map(([key, label]) => ({ label, n: Number(s[key] ?? 0) }))} />
      {result.assignments && <Assignments a={result.assignments} done />}
    </>
  );
}

function Box({ tone, children }: { tone: 'ok' | 'bad' | 'busy'; children: ReactNode }) {
  const colour = tone === 'bad' ? 'var(--alert)' : 'var(--accent)';
  return <div role={tone === 'bad' ? 'alert' : 'status'} style={{ border: `1px solid ${colour}`, borderRadius: 10, padding: '10px 12px', marginTop: 12, fontSize: 13 }}>{children}</div>;
}

/** Copies text; falls back to a hidden text box where the clipboard API is not allowed. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

const FORMATS: Array<{ key: ImportFormat; label: string }> = [
  { key: 'xlsx', label: 'Excel' },
  { key: 'csv', label: 'CSV' },
  { key: 'json', label: 'JSON' },
];

/**
 * One row per format: its template and its AI prompt. The prompt is copied,
 * never shown. HR gives the AI the prompt, the template and their own sheet.
 */
export function Formats({ busy, onFail }: { busy: boolean; onFail: (message: string) => void }) {
  const [prompts, setPrompts] = useState<Record<ImportFormat, string> | null>(null);
  const [copied, setCopied] = useState<ImportFormat | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => assetsApi.importPrompts()).then((p) => { if (live && p) setPrompts(p); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async (format: ImportFormat) => {
    const text = prompts?.[format] ?? (await Promise.resolve().then(() => assetsApi.importPrompts()).then((p) => { setPrompts(p); return p?.[format] ?? ''; }).catch(() => ''));
    if (text && await copyText(text)) setCopied(format);
    else onFail('The prompt could not be copied. Try again.');
  };
  const download = async (format: ImportFormat) => {
    try {
      await assetsApi.downloadWorkbookTemplate(format);
    } catch {
      onFail('The template did not download. Try again.');
    }
  };
  return (
    <div role="group" aria-label="Templates" style={{ border: '1px solid var(--line)', borderRadius: 12, marginBottom: 12 }}>
      {FORMATS.map((f, i) => (
        <div key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: i ? '1px solid var(--line)' : undefined, flexWrap: 'wrap' }}>
          <b style={{ flex: 1, minWidth: 60, fontSize: 13 }}>{f.label}</b>
          <button type="button" className={cx('btn')} disabled={busy} onClick={() => void download(f.key)} aria-label={`Download ${f.label} template`}>Download template</button>
          <button type="button" className={cx('btn')} disabled={busy} onClick={() => void copy(f.key)} aria-label={`Copy ${f.label} prompt`} style={{ minWidth: 112 }}>{copied === f.key ? 'Copied' : 'Copy prompt'}</button>
        </div>
      ))}
    </div>
  );
}

const doneMessage = (result: WorkbookImportResult) => {
  if (result.alreadyImported) return 'This workbook was already imported. Nothing was added twice.';
  const total = Object.values(result.summary ?? {}).reduce((sum, n) => sum + Number(n || 0), 0);
  return `Imported ${total} records`;
};

export function AssetsImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [analysis, setAnalysis] = useState<WorkbookAnalysis | null>(null);
  const [result, setResult] = useState<WorkbookImportResult | null>(null);
  const [failure, setFailure] = useState<{ message: string; errors: string[] } | null>(null);
  const busy = importing;

  const choose = async (picked?: File) => {
    setFile(picked ?? null);
    setAnalysis(null);
    setFailure(null);
    if (!picked) return;
    setChecking(true);
    try {
      const res = await assetsApi.analyzeWorkbook(picked);
      setAnalysis(res);
      if (!res.canImport) setFailure({ message: `${res.errorCount} ${res.errorCount === 1 ? 'problem' : 'problems'} to fix in the sheet first. Nothing was saved.`, errors: res.errors });
    } catch (e) {
      setFailure(importFailure(e));
    } finally {
      setChecking(false);
    }
  };

  const go = async () => {
    if (!file || !analysis?.canImport) return;
    setImporting(true);
    setFailure(null);
    try {
      const res = await assetsApi.importWorkbook(file);
      // Inventory Management reads the same records.
      await client.invalidateQueries({ queryKey: ['asset-management'] });
      setResult(res);
      // The result starts at the top: what was saved first.
      requestAnimationFrame(() => document.getElementById('as-import-title')?.closest('[role="dialog"]')?.querySelectorAll('div').forEach((el) => { if (el.scrollTop) el.scrollTop = 0; }));
    } catch (e) {
      setFailure(importFailure(e));
    } finally {
      setImporting(false);
    }
  };

  const finish = () => (result ? onDone(doneMessage(result)) : onClose());

  return (
    <Dialog
      title={result ? 'Asset sheet imported' : 'Import asset sheet'}
      id="as-import-title"
      busy={busy}
      onClose={finish}
      wide
      foot={
        result ? (
          <>
            <span />
            <button type="button" className={cx('btn', 'p')} onClick={finish}>Done</button>
          </>
        ) : (
          <>
            <span />
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
              <button type="button" className={cx('btn', 'p')} disabled={busy || checking || !analysis?.canImport} onClick={() => void go()}>{importing ? 'Importing…' : 'Import data'}</button>
            </span>
          </>
        )
      }
    >
      {result ? (
        <Result result={result} />
      ) : (
        <>
          <Formats busy={busy} onFail={(message) => setFailure({ message, errors: [] })} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 12, border: '2px dashed var(--line)', borderRadius: 12, padding: 16, cursor: 'pointer' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file ? file.name : 'Choose a file'}</b>
              <small style={{ color: 'var(--muted)' }}>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · click to pick another` : 'Excel, CSV or JSON · up to 20 MB'}</small>
            </span>
            <span className={cx('btn')}>Browse</span>
            <input ref={input} type="file" accept=".xlsx,.csv,.json" className="sr-only" aria-label="Asset file" disabled={busy} onChange={(e) => void choose(e.target.files?.[0])} />
          </label>

          {checking && <Box tone="busy">Reading the sheets, headings and rows…</Box>}

          {failure && (
            <Box tone="bad">
              <b>{failure.message}</b>
              {failure.errors.length > 0 && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
                  {failure.errors.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              )}
            </Box>
          )}

          {analysis?.canImport && <Box tone="ok"><b>Ready to import.</b> Nothing is saved until you press Import data.</Box>}
          {analysis?.canImport && analysis.assignments && <Assignments a={analysis.assignments} />}

          {analysis && analysis.sheets.length > 0 && (
            <details style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>Sheets read ({analysis.sheets.length})</summary>
              <table style={{ width: '100%', marginTop: 6, fontSize: 13, borderCollapse: 'collapse' }}>
                <tbody>
                  {analysis.sheets.map((s) => (
                    <tr key={`${s.name}-${s.category}`} style={{ borderTop: '1px solid var(--line)' }}>
                      <td style={{ padding: '5px 0' }}>{s.name}</td>
                      <td style={{ padding: '5px 8px', color: 'var(--muted)' }}>read as {SHEET_KIND[s.category] ?? s.category}</td>
                      <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 600 }}>{s.rows} rows</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          {analysis && <List title="Sheets not read (Apex could not tell what they hold)" items={analysis.ignoredSheets} />}
          {analysis && <List title="Doubts the AI listed (not imported; check them in the original sheet)" items={(analysis.issues ?? []).map((x) => [x.sheet, x.row && `row ${x.row}`].filter(Boolean).join(' ') + (x.problem ? `: ${x.problem}` : ''))} />}
        </>
      )}
    </Dialog>
  );
}
