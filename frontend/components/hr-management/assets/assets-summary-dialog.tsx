'use client';

// Asset summary: how many of each kind of asset there is, as on Inventory →
// Asset summary (types counted by name in any case, so "Laptop" and "LAPTOP"
// are one line; retired items are not counted). It follows the header filters.
import type { AssetsTabData } from './assets-types';
import { Dialog, cx } from './assets-ui';

export type SummaryLine = { key: string; label: string; free: number; inUse: number; inRepair: number; total: number };

/** "HARD DRIVE" → "Hard drive"; a name typed in mixed case is kept as typed. */
const labelOf = (names: string[]) => {
  const typed = names.find((n) => n !== n.toUpperCase());
  if (typed) return typed.trim();
  const upper = names[0].trim();
  return upper.charAt(0) + upper.slice(1).toLowerCase();
};

/** One line per type name; In use counts items given out, reserved for a form or still with a leaver. */
export function summaryLines(byType: AssetsTabData['byType']): SummaryLine[] {
  const lines = new Map<string, SummaryLine & { names: string[] }>();
  for (const t of byType) {
    const key = t.label.trim().toUpperCase() || 'NO TYPE';
    const line = lines.get(key) ?? { key, label: '', names: [], free: 0, inUse: 0, inRepair: 0, total: 0 };
    if (!line.names.includes(t.label)) line.names.push(t.label);
    line.free += t.spare;
    line.inUse += t.inUse + t.reserved + t.withLeavers;
    line.inRepair += t.inRepair;
    line.total += t.total;
    lines.set(key, line);
  }
  return [...lines.values()]
    .filter((l) => l.total > 0)
    .map(({ names, ...l }) => ({ ...l, label: labelOf(names) }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

export function AssetsSummaryDialog({ data, filtered, onClose }: { data: AssetsTabData; filtered: boolean; onClose: () => void }) {
  const lines = summaryLines(data.byType);
  const sum = (pick: (l: SummaryLine) => number) => lines.reduce((s, l) => s + pick(l), 0);
  const th = { padding: '10px 12px', fontSize: 12, fontWeight: 700, textAlign: 'right' as const, color: '#fff', background: 'var(--brand)', textTransform: 'uppercase' as const, letterSpacing: '.03em' };
  const td = { padding: '8px 12px', textAlign: 'right' as const, fontVariantNumeric: 'tabular-nums' as const };
  return (
    <Dialog
      title="Asset summary"
      id="as-summary-title"
      onClose={onClose}
      foot={<><span /><button type="button" className={cx('btn', 'p')} onClick={onClose}>Close</button></>}
    >
      {filtered && <p className={cx('sub')} style={{ margin: '0 0 10px' }}>For the filters picked.</p>}
      {!lines.length ? (
        <p className={cx('sub')} style={{ margin: 0, padding: '24px 0', textAlign: 'center' }}>No assets to count.</p>
      ) : (
        <div style={{ border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead style={{ background: 'var(--brand)' }}>
              <tr>
                <th scope="col" style={{ ...th, textAlign: 'left' }}>Type</th>
                <th scope="col" style={th}>Free</th>
                <th scope="col" style={th}>In use</th>
                <th scope="col" style={th}>In repair</th>
                <th scope="col" style={th}>Total</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} style={{ borderTop: '1px solid var(--line)' }}>
                  <th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 600 }}>{l.label}</th>
                  <td style={{ ...td, fontWeight: 700, color: l.free === 0 ? 'var(--alert)' : 'var(--s1)' }}>{l.free}</td>
                  <td style={td}>{l.inUse}</td>
                  <td style={{ ...td, color: l.inRepair ? undefined : 'var(--muted)' }}>{l.inRepair}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{l.total}</td>
                </tr>
              ))}
            </tbody>
            <tfoot style={{ borderTop: '2px solid var(--line)', background: '#F1F7F4', fontWeight: 700 }}>
              <tr>
                <th scope="row" style={{ ...td, textAlign: 'left' }}>All assets</th>
                <td style={td}>{sum((l) => l.free)}</td>
                <td style={td}>{sum((l) => l.inUse)}</td>
                <td style={td}>{sum((l) => l.inRepair)}</td>
                <td style={td}>{sum((l) => l.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Dialog>
  );
}
