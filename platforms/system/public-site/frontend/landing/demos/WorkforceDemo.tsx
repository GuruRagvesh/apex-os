'use client';

import { useState } from 'react';
import { Fingerprint, Check, CalendarDays } from 'lucide-react';
import { AppFrame } from './AppFrame';
import { C, tint } from '../theme';
import s from '../landing.module.css';

// Late and off are the product's attendance colours; present follows the page theme.
const PRESENT = C.present;
const LATE = '#964104';
const OFF = '#2767B0';

const WEEK = [
  { d: 'Mon', status: 'Present', color: PRESENT },
  { d: 'Tue', status: 'Present', color: PRESENT },
  { d: 'Wed', status: 'Late', color: LATE },
  { d: 'Thu', status: 'Present', color: PRESENT },
];

export function WorkforceDemo() {
  const [punched, setPunched] = useState(false);
  const [approved, setApproved] = useState(false);

  return (
    <AppFrame title="HRMS · Attendance and leave">
      <div className="grid gap-4 sm:grid-cols-[1.2fr_1fr]">
        <div className="rounded-sm p-4" style={{ backgroundColor: C.wash, border: `1px solid ${C.line}` }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: C.inkSoft }}>This week · Priya S.</p>
          <div className="mt-3 grid grid-cols-5 gap-1 xl:gap-2">
            {WEEK.map((w) => (
              <div key={w.d} className="rounded-sm px-0 py-2 text-center" style={{ backgroundColor: tint(w.color, 6), border: `1px solid ${tint(w.color, 20)}` }}>
                <p className="text-[10px] font-semibold" style={{ color: C.inkSoft }}>{w.d}</p>
                <span className="mx-auto mt-1 block h-2 w-2 rounded-full" style={{ backgroundColor: w.color }} />
                <p className="mt-1 text-[10px] font-semibold" style={{ color: w.color }}>{w.status}</p>
              </div>
            ))}
            <div
              className={`rounded-sm px-0 py-2 text-center transition-all duration-500 ${punched ? s.burst : ''}`}
              style={{ backgroundColor: punched ? tint(PRESENT, 8) : '#fff', border: `1px ${punched ? 'solid' : 'dashed'} ${punched ? tint(PRESENT, 33) : C.line}` }}
            >
              <p className="text-[10px] font-semibold" style={{ color: C.inkSoft }}>Fri</p>
              <span className="mx-auto mt-1 block h-2 w-2 rounded-full" style={{ backgroundColor: punched ? PRESENT : '#C9CFD9' }} />
              <p className="mt-1 text-[10px] font-semibold" style={{ color: punched ? PRESENT : C.inkSoft }}>{punched ? 'Present' : 'Not in'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPunched(true)}
            disabled={punched}
            className={`mt-4 inline-flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-semibold disabled:cursor-default ${s.btnPrimary}`}
          >
            {punched ? <><Check size={16} aria-hidden /> Punched in at 09:02</> : <><Fingerprint size={16} aria-hidden /> Punch in</>}
          </button>
        </div>

        <div className="rounded-sm p-4" style={{ backgroundColor: C.wash, border: `1px solid ${C.line}` }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: C.inkSoft }}>Waiting for you</p>
          <div className="mt-3 flex items-start gap-3">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: OFF }}>RK</span>
            <div>
              <p className="text-sm font-bold" style={{ color: C.ink }}>Ravi K. · Casual leave</p>
              <p className="flex items-center gap-1 text-xs" style={{ color: C.inkSoft }}><CalendarDays size={12} aria-hidden /> 22–23 Dec · 2 days</p>
            </div>
          </div>
          {approved ? (
            <p className={`mt-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${s.rise}`} style={{ backgroundColor: tint(PRESENT, 7), color: PRESENT }}>
              <Check size={14} aria-hidden /> Approved by you · Ravi is notified
            </p>
          ) : (
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setApproved(true)} className={`flex-1 px-4 py-2 text-xs font-semibold ${s.btnPrimary}`}>
                Approve
              </button>
              <button type="button" disabled className={`flex-1 px-4 py-2 text-xs font-semibold ${s.btnGlass}`}>
                Decline
              </button>
            </div>
          )}
        </div>
      </div>
      <p className="mt-4 text-sm font-semibold" style={{ color: punched && approved ? C.brand : C.inkSoft }} aria-live="polite">
        {punched && approved ? 'Attendance and leave, done in two taps.' : 'Punch in, then clear the leave request.'}
      </p>
    </AppFrame>
  );
}
