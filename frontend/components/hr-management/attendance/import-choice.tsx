'use client';

// Import sheet: which sheet is it? Attendance, leave balances or holidays. Each opens its
// own import window, with its templates, its AI prompt and its earlier imports.
import { useEffect } from 'react';
import { cx } from './attendance-ui';

export type ImportKind = 'attendance' | 'balances' | 'holidays';

const KINDS: Array<{ key: ImportKind; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'attendance', title: 'Import attendance sheet', text: 'Days, punch times and status', icon: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  { key: 'balances', title: 'Import leave balance sheet', text: 'Leave left for each person', icon: <><path d="M4 20h16" /><path d="M7 16V9M12 16V5M17 16v-4" /></> },
  { key: 'holidays', title: 'Import holidays', text: 'Company holiday list for a year', icon: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M9 15.5l2 2 4-4" /></> },
];

export function ImportChoice({ onPick, onClose }: { onPick: (kind: ImportKind) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="import-choice-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('mbox')} style={{ width: 'min(680px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="import-choice-title">Import sheet</h3>
          <button type="button" className={cx('ib')} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={cx('bd', 'pick')}>
          {KINDS.map((k, i) => (
            <button key={k.key} type="button" autoFocus={i === 0} onClick={() => onPick(k.key)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{k.icon}</svg>
              <b>{k.title}</b>
              <small>{k.text}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
