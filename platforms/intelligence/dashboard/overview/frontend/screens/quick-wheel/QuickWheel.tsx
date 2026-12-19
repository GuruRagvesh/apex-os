'use client';

// The quick access wheel (canvas page 41): 8 slots round Axel, who turns to
// look at the slot you aim at. A slot with shortcuts fans them out in an inner
// ring a moment after you settle on it. Click a slot or a shortcut to open it.
// Keys: ← → move, 1–8 pick, Enter open, Esc close. Customise sits under the wheel.

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { ModalPortal } from '@apex/shared-ui';
import s from './quick-wheel.module.css';

export interface WheelSlotView {
  label: string;
  icon: ReactNode;
  /** A live line under the name (e.g. "3 saved"). */
  status?: string;
  /** Shown in the centre when there is no live line. */
  description?: string;
}
export interface WheelSub { id: string; label: string; icon: ReactNode; run: () => void }

const SLOT_DEG = 45;
const SUB_DEG = 40;
const rad = (deg: number) => (deg * Math.PI) / 180;
const f2 = (n: number) => Number(n.toFixed(2));

function useWheelSize() {
  const [d, setD] = useState(640);
  useEffect(() => {
    const update = () => setD(Math.round(Math.max(440, Math.min(640, Math.min(window.innerWidth, window.innerHeight - 110) * 0.86))));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return d;
}

export function QuickWheel({ slots, subs, onChoose, onCustomise, onClose }: {
  slots: (WheelSlotView | null)[];
  /** Each slot's own shortcuts (inner ring). */
  subs: WheelSub[][];
  onChoose: (index: number) => void;
  onCustomise: () => void;
  onClose: () => void;
}) {
  const D = useWheelSize();
  const C = D / 2;
  const k = D / 640; // the drawing is 640 px
  // a ring round open space (owner, 19 Dec): slices 95 deep with icons only, inner pieces 51 deep;
  // the centre holds the info box (it names what you point at) and a pointer
  const RO = 300 * k, RI = 205 * k, SO = 199 * k, SI = 148 * k, DISC = 200 * k, STAGE = 100 * k;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ref = useRef<HTMLDivElement>(null);

  const [hl, setHl] = useState(0);
  const [sub, setSub] = useState(-1);
  const [subsFor, setSubsFor] = useState<number | null>(null);
  const [arm, setArm] = useState(0);
  const firstAim = useRef(true);

  useEffect(() => { ref.current?.focus(); }, []);
  // the inner ring fans out a moment after you settle on a slot
  useEffect(() => {
    setSubsFor(null);
    setSub(-1);
    const t = window.setTimeout(() => setSubsFor(hl), firstAim.current ? 380 : 240);
    firstAim.current = false;
    return () => window.clearTimeout(t);
  }, [hl]);

  const at = useCallback((r: number, deg: number) => ({ x: C + r * Math.sin(rad(deg)), y: C - r * Math.cos(rad(deg)) }), [C]);
  // a ring piece; rc rounds its corners like the reference wheel
  const sector = (r1: number, r2: number, a1: number, a2: number, gap: number, rc = 0) => {
    if (rc) {
      const g = (r: number) => (gap / 2 / r) * (180 / Math.PI), d = (r: number) => (rc / r) * (180 / Math.PI);
      const P = (r: number, ang: number) => { const p = at(r, ang); return `${f2(p.x)} ${f2(p.y)}`; };
      return `M ${P(r2, a1 + g(r2) + d(r2))} A ${f2(r2)} ${f2(r2)} 0 0 1 ${P(r2, a2 - g(r2) - d(r2))}` +
        ` Q ${P(r2, a2 - g(r2))} ${P(r2 - rc, a2 - g(r2 - rc))} L ${P(r1 + rc, a2 - g(r1 + rc))}` +
        ` Q ${P(r1, a2 - g(r1))} ${P(r1, a2 - g(r1) - d(r1))} A ${f2(r1)} ${f2(r1)} 0 0 0 ${P(r1, a1 + g(r1) + d(r1))}` +
        ` Q ${P(r1, a1 + g(r1))} ${P(r1 + rc, a1 + g(r1 + rc))} L ${P(r2 - rc, a1 + g(r2 - rc))}` +
        ` Q ${P(r2, a1 + g(r2))} ${P(r2, a1 + g(r2) + d(r2))} Z`;
    }
    const g1 = (gap / 2 / r1) * (180 / Math.PI), g2 = (gap / 2 / r2) * (180 / Math.PI);
    const p1 = at(r2, a1 + g2), p2 = at(r2, a2 - g2), p3 = at(r1, a2 - g1), p4 = at(r1, a1 + g1);
    const large = a2 - a1 > 180 ? 1 : 0;
    return `M ${f2(p1.x)} ${f2(p1.y)} A ${f2(r2)} ${f2(r2)} 0 ${large} 1 ${f2(p2.x)} ${f2(p2.y)} L ${f2(p3.x)} ${f2(p3.y)} A ${f2(r1)} ${f2(r1)} 0 ${large} 0 ${f2(p4.x)} ${f2(p4.y)} Z`;
  };

  const shown = subsFor === hl ? (subs[hl] ?? []) : [];
  const subStart = hl * SLOT_DEG - (shown.length * SUB_DEG) / 2;
  const subAngle = (j: number) => subStart + (j + 0.5) * SUB_DEG;
  // each inner piece's name follows its curve, always upright: on the top half it runs clockwise near the
  // inner edge with the icon outside it; on the bottom half it runs the other way near the outer edge
  const subLayout = (j: number) => {
    const mid = subAngle(j), up = Math.cos(rad(mid)) >= 0;
    const a1 = subStart + j * SUB_DEG + 3, a2 = subStart + (j + 1) * SUB_DEG - 3;
    const tr = (up ? 160 : 190) * k, q1 = at(tr, a1), q2 = at(tr, a2);
    const path = up
      ? `M ${f2(q1.x)} ${f2(q1.y)} A ${f2(tr)} ${f2(tr)} 0 0 1 ${f2(q2.x)} ${f2(q2.y)}`
      : `M ${f2(q2.x)} ${f2(q2.y)} A ${f2(tr)} ${f2(tr)} 0 0 0 ${f2(q1.x)} ${f2(q1.y)}`;
    return { icon: at((up ? 185 : 162) * k, mid), path };
  };
  const target = sub >= 0 && shown[sub] ? subAngle(sub) : hl * SLOT_DEG;
  // the pointer takes the short way round
  useEffect(() => { setArm((a) => a + ((((target - a) % 360) + 540) % 360) - 180); }, [target]);

  // the pointer in the wheel's own drawing units (the page may be scaled, e.g. the 90% view)
  const local = (el: HTMLElement, x: number, y: number) => {
    const r = el.getBoundingClientRect();
    const scale = r.width / D || 1;
    return { dx: (x - r.left) / scale - C, dy: (y - r.top) / scale - C };
  };
  const aim = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const { dx, dy } = local(el, e.clientX, e.clientY);
    const dist = Math.hypot(dx, dy);
    if (dist < STAGE) return;
    let ang = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    if (shown.length && dist <= SO + 4) {
      const rel = (((ang - subStart) % 360) + 360) % 360;
      if (rel < shown.length * SUB_DEG) { setSub(dist >= SI - 2 ? Math.floor(rel / SUB_DEG) : -1); return; }
    }
    if (sub !== -1) setSub(-1);
    const i = Math.round(ang / SLOT_DEG) % 8;
    if (i !== hl) setHl(i);
  };
  // a click on the wheel acts on what you aim at; outside the wheel it closes
  const clickWheel = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const el = ref.current;
    if (!el) return;
    const { dx, dy } = local(el, e.clientX, e.clientY);
    const dist = Math.hypot(dx, dy);
    if (dist < STAGE) return;
    if (dist > RO + 16) { onClose(); return; }
    if (sub >= 0 && shown[sub]) shown[sub].run(); else onChoose(hl);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); setHl((hl + 1) % 8); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); setHl((hl + 7) % 8); }
    else if (e.key === 'Enter' && e.target === ref.current) { e.preventDefault(); onChoose(hl); }
    else if (/^[1-8]$/.test(e.key)) { e.preventDefault(); onChoose(Number(e.key) - 1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); onCustomise(); }
  };

  const hs = slots[hl] ?? null;
  const hsub = sub >= 0 ? shown[sub] : undefined;
  const centreName = hsub ? hsub.label : hs ? hs.label : 'Empty slot';
  const centreStatus = hsub ? `${hs?.label ?? ''} shortcut` : hs ? (hs.status || hs.description || '') : 'Click to add a quick action';
  const v = (name: string) => `var(${name})`;

  return (
    <ModalPortal>
      <div className={s.root} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
        {/* blur set here: the CSS build drops backdrop-filter from the module */}
        <div className={s.backdrop} aria-hidden="true" onClick={onClose} style={{ backdropFilter: 'blur(7px)', WebkitBackdropFilter: 'blur(7px)' }} />
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label="Quick access wheel"
          tabIndex={-1}
          className={s.wheel}
          style={{ width: D, height: D }}
          onPointerMove={aim}
          onPointerDown={aim}
          onClick={clickWheel}
          onKeyDown={onKeyDown}
        >
          <svg width={D} height={D} aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
            <defs>
              <radialGradient id={`${uid}seg`} cx={C} cy={C} r={RO} gradientUnits="userSpaceOnUse"><stop offset="0.53" style={{ stopColor: v('--qw-seg-in') }} /><stop offset="1" style={{ stopColor: v('--qw-seg-out') }} /></radialGradient>
              <radialGradient id={`${uid}act`} cx={C} cy={C} r={RO} gradientUnits="userSpaceOnUse"><stop offset="0.53" style={{ stopColor: v('--qw-act-in') }} /><stop offset="1" style={{ stopColor: v('--qw-act-out') }} /></radialGradient>
              <radialGradient id={`${uid}disc`} cx={C} cy={C} r={DISC} gradientUnits="userSpaceOnUse"><stop offset="0" style={{ stopColor: v('--qw-disc-in') }} /><stop offset="0.55" style={{ stopColor: v('--qw-disc-mid') }} /><stop offset="1" style={{ stopColor: v('--qw-disc-out') }} /></radialGradient>
              <filter id={`${uid}base`} x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="18" floodColor="#000" floodOpacity="0.6" /></filter>
              <filter id={`${uid}shadow`} x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#000" floodOpacity="0.55" /></filter>
              <filter id={`${uid}hot`} x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="0" stdDeviation="9" style={{ floodColor: v('--qw-glow') }} floodOpacity="1" /><feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#000" floodOpacity="0.45" /></filter>
            </defs>
            <circle cx={C} cy={C} r={303 * k} style={{ fill: v('--qw-base') }} filter={`url(#${uid}base)`} />

            {/* the open centre fades into the wheel: no edge line */}
            <circle cx={C} cy={C} r={DISC} fill={`url(#${uid}disc)`} />
            {slots.map((slot, i) => {
              const a = i * SLOT_DEG, hot = i === hl, pop = hot ? 7 * k : 0;
              const num = at(287 * k, a + SLOT_DEG / 2 - 6);
              return (
                <g key={i} style={{ transform: `translate(${f2(pop * Math.sin(rad(a)))}px, ${f2(-pop * Math.cos(rad(a)))}px)`, transition: 'transform .18s ease-out' }}>
                  <path
                    d={sector(RI, RO, a - SLOT_DEG / 2, a + SLOT_DEG / 2, 8 * k, 12 * k)}
                    fill={hot ? `url(#${uid}act)` : slot ? `url(#${uid}seg)` : undefined}
                    style={{ ...(hot || slot ? {} : { fill: v('--qw-empty') }), stroke: v(hot ? '--qw-stroke-hot' : '--qw-stroke') }}
                    strokeWidth={hot ? 1.8 : 1.3}
                    strokeDasharray={slot ? undefined : '5 5'}
                    strokeLinejoin="round"
                    filter={`url(#${uid}${hot ? 'hot' : 'shadow'})`}
                  />
                  <circle cx={num.x} cy={num.y} r={9} fill={hot ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.08)'} />
                  <text x={num.x} y={num.y + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" style={{ fill: hot ? '#ffffff' : v('--qw-num') }}>{i + 1}</text>
                </g>
              );
            })}

            {shown.map((b, j) => (
              <path
                key={`${hl}-${b.id}`}
                d={sector(SI, SO, subStart + j * SUB_DEG, subStart + (j + 1) * SUB_DEG, 6 * k, 8 * k)}
                style={{ fill: v(j === sub ? '--qw-sub-on' : '--qw-sub'), stroke: v(j === sub ? '--qw-sub-stroke-on' : '--qw-sub-stroke') }}
                strokeWidth="1.2"
                strokeLinejoin="round"
                filter={`url(#${uid}shadow)`}
              />
            ))}
            {shown.map((b, j) => {
              const id = `${uid}tp${hl}-${j}`;
              return (
                <g key={`t-${hl}-${b.id}`} style={{ pointerEvents: 'none' }}>
                  <path id={id} d={subLayout(j).path} fill="none" />
                  <text fontSize="13" fontWeight="700" letterSpacing="0.2" style={{ fill: j === sub ? '#ffffff' : v('--qw-sub-text') }}>
                    <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">{b.label}</textPath>
                  </text>
                </g>
              );
            })}
          </svg>

          {/* the pointer: a soft beam and an arrowhead that turn to the slot or shortcut under the mouse */}
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', transform: `rotate(${arm}deg)`, transition: 'transform .3s cubic-bezier(.3,1.4,.5,1)' }}>
            <svg width={D} height={D} viewBox="0 0 640 640" style={{ overflow: 'visible' }}>
              <defs>
                <radialGradient id={`${uid}beam`} cx="320" cy="320" r="124" gradientUnits="userSpaceOnUse"><stop offset="0.66" style={{ stopColor: v('--qw-beam'), stopOpacity: 0 }} /><stop offset="1" style={{ stopColor: v('--qw-beam'), stopOpacity: 0.32 }} /></radialGradient>
              </defs>
              <path d="M 286.4 202.7 A 122 122 0 0 1 353.6 202.7 L 343.7 237.3 A 86 86 0 0 0 296.3 237.3 Z" fill={`url(#${uid}beam)`} />
              <path d="M 320 196 L 336.5 221.4 L 320 212 L 303.5 221.4 Z" strokeWidth="2.5" strokeLinejoin="round" style={{ fill: v('--qw-pointer'), stroke: v('--qw-pointer'), filter: `drop-shadow(0 0 6px ${v('--qw-beam')})` }} />
            </svg>
          </div>

          {slots.map((slot, i) => {
            const a = i * SLOT_DEG, hot = i === hl;
            const p = at((253 + (hot ? 7 : 0)) * k, a);
            const style: CSSProperties = { left: p.x, top: p.y, width: 64 * k, height: 64 * k };
            return (
              <button
                key={i}
                type="button"
                className={s.slot}
                style={style}
                aria-label={slot ? `${i + 1}, ${slot.label}${slot.status ? `, ${slot.status}` : ''}` : `Add a quick action in slot ${i + 1}`}
                onPointerEnter={() => setHl(i)}
                onFocus={() => setHl(i)}
                onClick={() => onChoose(i)}
              >
                {slot ? (
                  // icon only: the centre box says what it is
                  <span style={{ color: hot ? '#ffffff' : v('--qw-icon'), display: 'flex' }} className="[&_svg]:h-[30px] [&_svg]:w-[30px] [&_svg]:stroke-[1.8]">{slot.icon}</span>
                ) : (
                  <span style={{ display: 'flex', width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: '50%', border: `1px dashed ${v('--qw-stroke')}`, color: v('--qw-icon') }}>
                    <Plus size={15} aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}

          {shown.map((b, j) => {
            const p = subLayout(j).icon;
            return (
              <button
                key={`${hl}-${b.id}`}
                type="button"
                className={`${s.sub} [&_svg]:h-5 [&_svg]:w-5`}
                style={{ left: p.x, top: p.y, width: 40 * k, height: 40 * k, color: j === sub ? '#ffffff' : v('--qw-sub-text') }}
                aria-label={`${b.label} (${hs?.label ?? ''})`}
                onPointerEnter={() => setSub(j)}
                onFocus={() => setSub(j)}
                onClick={() => b.run()}
              >
                {b.icon}
              </button>
            );
          })}

          <div className={s.glass} style={{ left: C, top: C, transform: 'translate(-50%, -50%)', gap: 2, padding: '10px 18px', width: 'max-content', maxWidth: 200 * k }}>
            <span aria-live="polite" className="max-w-full text-[20px] font-bold leading-tight text-white [overflow-wrap:anywhere] [text-wrap:balance]">{centreName}</span>
            {centreStatus && <span className="max-w-full text-[14px] leading-snug [overflow-wrap:anywhere] [text-wrap:balance]" style={{ color: v('--qw-glass-status') }}>{centreStatus}</span>}
          </div>
        </div>
        <button type="button" className={s.customise} onClick={onCustomise}>
          <Pencil size={18} aria-hidden="true" /> Customise
        </button>
      </div>
    </ModalPortal>
  );
}
