'use client';

// Customise the wheel's 8 slots: move them, swap one for something from the
// library or your own link, take one off, or reset to the default wheel.
// Saved in this browser; an open wheel follows at once.

import { useState } from 'react';
import { ChevronDown, ChevronUp, Orbit, Pencil, Plus, RotateCcw, Shuffle, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { PeoplePopup } from '@apex/shared-ui';
import { isGoodLink, isOwnSlot, WHEEL_ACTIONS, WHEEL_DEFAULT, WHEEL_ICONS, WHEEL_SLOTS, wheelAction, useWheelSlots, type StoredSlot } from './wheel-slots';

function Tile({ icon, empty }: { icon?: React.ReactNode; empty?: boolean }) {
  return empty
    ? <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] border-2 border-dashed border-[var(--border-primary)] text-[var(--text-secondary)]"><Plus size={14} aria-hidden="true" /></span>
    : <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--apex-brand-soft,rgba(24,70,139,.1))] text-[var(--apex-brand,#18468B)] [&_svg]:size-4">{icon}</span>;
}
const iconBtn = 'rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-30';
const label = 'mb-2 flex justify-between text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]';

export function WheelCustomise({ userId, onClose, onOpenWheel }: { userId: string; onClose: () => void; onOpenWheel: () => void }) {
  const { slots, save } = useWheelSlots(userId);
  const [pick, setPick] = useState<number | null>(null);
  const [own, setOwn] = useState<{ label: string; href: string; icon: string } | null>(null);
  const [sure, setSure] = useState(false);

  const used = slots.filter(Boolean).length;
  const ids = slots.map((s) => (typeof s === 'string' ? s : null));
  const library = WHEEL_ACTIONS.filter((a) => !ids.includes(a.id));
  const ownOk = !!own && own.label.trim().length > 0 && isGoodLink(own.href);

  const place = (value: StoredSlot, name: string) => {
    const at = pick ?? slots.findIndex((s) => s === null);
    if (at < 0) { toast('The wheel holds 8. Press Swap on a slot first.'); return false; }
    save(slots.map((s, i) => (i === at ? value : s)));
    toast.success(`${name} is in slot ${at + 1}`);
    setPick(null);
    return true;
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= WHEEL_SLOTS) return;
    const next = [...slots];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
    if (pick === i) setPick(j);
  };

  const footer = <>
    <button
      type="button"
      onClick={() => { if (!sure) { setSure(true); return; } save([...WHEEL_DEFAULT]); setSure(false); setPick(null); toast.success('Wheel reset to the default'); }}
      onBlur={() => setSure(false)}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[14px] font-semibold ${sure ? 'bg-amber-500 text-white' : 'border border-[var(--apex-brand-border,rgba(24,70,139,.35))] text-[var(--apex-brand,#18468B)] hover:bg-[var(--apex-brand-soft,rgba(24,70,139,.1))]'}`}
    >
      <RotateCcw size={14} aria-hidden="true" /> {sure ? 'Yes, reset the wheel' : 'Reset to default'}
    </button>
    <span className="hidden flex-1 sm:block" />
    <button type="button" onClick={onOpenWheel} className="inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-[var(--apex-brand,#18468B)] px-3.5 py-2 text-[14px] font-semibold text-white hover:bg-[var(--accent-hover,#0f3266)]">
      <Orbit size={15} aria-hidden="true" /> Open the wheel
    </button>
  </>;

  return (
    <PeoplePopup title="Customise" subtitle={`${used} of ${WHEEL_SLOTS} slots used`} icon={<Pencil size={20} />} onClose={onClose} dismissPolicy="data-entry" width={900} footer={footer}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section>
          <p className={label}><span>Wheel slots</span><span>{used}/{WHEEL_SLOTS}</span></p>
          <ol className="flex flex-col gap-1.5">
            {slots.map((s, i) => {
              const a = typeof s === 'string' ? wheelAction(s) : null;
              const o = isOwnSlot(s) ? s : null;
              const name = a?.label ?? o?.label ?? null;
              const picking = pick === i;
              return (
                <li key={i} className={`flex items-center gap-2 rounded-[12px] border px-2 py-1.5 ${picking ? 'border-[var(--apex-brand,#18468B)] bg-[var(--apex-brand-soft,rgba(24,70,139,.1))]' : 'border-[var(--border-primary)]'}`}>
                  <span className="w-5 text-center text-[12px] font-bold text-[var(--text-secondary)]">{i + 1}</span>
                  <Tile empty={!name} icon={a ? WHEEL_ICONS[a.icon] : o ? (WHEEL_ICONS[o.icon] ?? WHEEL_ICONS.link) : null} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-[var(--text-primary)]">{name ?? 'Empty'}</span>
                    <span className="block truncate text-[12px] text-[var(--text-secondary)]">{a ? a.description : o ? o.href : picking ? 'Pick from the library' : 'Free slot'}</span>
                  </span>
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move slot ${i + 1} up`} className={iconBtn}><ChevronUp size={15} aria-hidden="true" /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === WHEEL_SLOTS - 1} aria-label={`Move slot ${i + 1} down`} className={iconBtn}><ChevronDown size={15} aria-hidden="true" /></button>
                  <span className="flex w-[88px] justify-end gap-1">
                    <button type="button" onClick={() => setPick(picking ? null : i)} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold ${picking ? 'bg-[var(--apex-brand,#18468B)] text-white' : 'border border-[var(--border-primary)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]'}`}>
                      <Shuffle size={11} aria-hidden="true" /> {picking ? 'Picking' : name ? 'Swap' : 'Fill'}
                    </button>
                    {name && <button type="button" onClick={() => save(slots.map((x, j) => (j === i ? null : x)))} aria-label={`Take ${name} off the wheel`} className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600"><X size={14} aria-hidden="true" /></button>}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        <section>
          <p className={label}><span>{pick !== null ? `Put in slot ${pick + 1}` : 'Library'}</span></p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {library.map((a) => (
              <button key={a.id} type="button" onClick={() => place(a.id, a.label)} title={a.description} className="flex items-center gap-2 rounded-[12px] border border-[var(--border-primary)] px-2 py-1.5 text-left hover:border-[var(--apex-brand,#18468B)] hover:bg-[var(--apex-brand-soft,rgba(24,70,139,.06))]">
                <Tile icon={WHEEL_ICONS[a.icon]} />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-[var(--text-primary)]">{a.label}</span>
                  <span className="block truncate text-[12px] text-[var(--text-secondary)]">{a.description}</span>
                </span>
              </button>
            ))}
            {!own && (
              <button type="button" onClick={() => setOwn({ label: '', href: '', icon: 'link' })} className="flex items-center gap-2 rounded-[12px] border-2 border-dashed border-[var(--border-primary)] px-2 py-1.5 text-left text-[14px] font-semibold text-[var(--text-secondary)] hover:border-[var(--apex-brand,#18468B)] hover:text-[var(--apex-brand,#18468B)]">
                <span className="flex size-8 items-center justify-center"><Plus size={16} aria-hidden="true" /></span> Your own link…
              </button>
            )}
          </div>
          {own && (
            <div className="mt-2 rounded-[12px] border border-[var(--border-primary)] p-3">
              <div className="mb-2 grid grid-cols-2 gap-2">
                <input value={own.label} onChange={(e) => setOwn({ ...own, label: e.target.value })} maxLength={22} placeholder="Name" aria-label="Link name" className="min-w-0 rounded-[10px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-2.5 py-1.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--apex-brand,#18468B)]" />
                <input value={own.href} onChange={(e) => setOwn({ ...own, href: e.target.value })} placeholder="/tickets or https://…" aria-label="Link" className="min-w-0 rounded-[10px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--apex-brand,#18468B)]" />
              </div>
              <div className="mb-2 flex flex-wrap gap-1" role="radiogroup" aria-label="Icon">
                {Object.entries(WHEEL_ICONS).map(([key, node]) => (
                  <button key={key} type="button" role="radio" aria-checked={own.icon === key} aria-label={`Icon ${key}`} onClick={() => setOwn({ ...own, icon: key })} className={`flex size-7 items-center justify-center rounded-md border [&_svg]:size-3.5 ${own.icon === key ? 'border-[var(--apex-brand,#18468B)] bg-[var(--apex-brand-soft,rgba(24,70,139,.1))] text-[var(--apex-brand,#18468B)]' : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-primary)]'}`}>{node}</button>
                ))}
              </div>
              {own.href.trim() && !isGoodLink(own.href) && <p className="mb-2 text-[12px] text-amber-700">Start with / for a page in Apex, or https:// for a website.</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setOwn(null)} className="rounded-[10px] border border-[var(--apex-brand-border,rgba(24,70,139,.35))] px-3 py-1.5 text-[12px] font-semibold text-[var(--apex-brand,#18468B)]">Cancel</button>
                <button type="button" disabled={!ownOk} onClick={() => { if (own && place({ id: `own-${Date.now()}`, label: own.label.trim(), icon: own.icon, href: own.href.trim() }, own.label.trim())) setOwn(null); }} className="rounded-[10px] bg-[var(--apex-brand,#18468B)] px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50">Add to the wheel</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </PeoplePopup>
  );
}
