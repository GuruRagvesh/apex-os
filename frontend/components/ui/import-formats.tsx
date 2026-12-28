'use client';

/**
 * The three ways to give Apex a sheet filled by an AI: Excel, CSV or JSON.
 * One row per format with its template and its AI prompt. The prompt is
 * copied, never shown. HR gives the AI the prompt, the template (not needed for attendance) and their
 * own sheet, then uploads what the AI sends back.
 *
 * Shared by every import pop-up (assets, leave balances, attendance, tickets). Each passes how
 * to load its prompts and download its templates.
 */
import { useEffect, useState } from 'react';

export type ImportFormat = 'xlsx' | 'csv' | 'json';

export const IMPORT_FORMATS: Array<{ key: ImportFormat; label: string }> = [
  { key: 'xlsx', label: 'Excel' },
  { key: 'csv', label: 'CSV' },
  { key: 'json', label: 'JSON' },
];

/** Copies text; falls back to a hidden text box where the clipboard API is not allowed. */
export async function copyText(text: string) {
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

export function ImportFormats({ busy, onFail, loadPrompts, download, buttonClass }: {
  busy: boolean;
  onFail: (message: string) => void;
  loadPrompts: () => Promise<Record<ImportFormat, string>>;
  download: (format: ImportFormat) => Promise<void>;
  buttonClass: string;
}) {
  const [prompts, setPrompts] = useState<Record<ImportFormat, string> | null>(null);
  const [copied, setCopied] = useState<ImportFormat | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(loadPrompts).then((p) => { if (live && p) setPrompts(p); }).catch(() => undefined);
    return () => { live = false; };
    // Loaded once per pop-up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async (format: ImportFormat) => {
    const text = prompts?.[format] ?? (await Promise.resolve().then(loadPrompts).then((p) => { setPrompts(p); return p?.[format] ?? ''; }).catch(() => ''));
    if (text && await copyText(text)) setCopied(format);
    else onFail('The prompt could not be copied. Try again.');
  };
  const get = async (format: ImportFormat) => {
    try {
      await download(format);
    } catch {
      onFail('The template did not download. Try again.');
    }
  };
  return (
    <div role="group" aria-label="Templates" style={{ border: '1px solid var(--line, var(--border-primary))', borderRadius: 12, marginBottom: 12 }}>
      {IMPORT_FORMATS.map((f, i) => (
        <div key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: i ? '1px solid var(--line, var(--border-primary))' : undefined, flexWrap: 'wrap' }}>
          <b style={{ flex: 1, minWidth: 60, fontSize: 13 }}>{f.label}</b>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void get(f.key)} aria-label={`Download ${f.label} template`}>Download template</button>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void copy(f.key)} aria-label={`Copy ${f.label} prompt`} style={{ minWidth: 112 }}>{copied === f.key ? 'Copied' : 'Copy prompt'}</button>
        </div>
      ))}
    </div>
  );
}
