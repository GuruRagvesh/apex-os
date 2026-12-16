'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Check, Timer, RotateCcw } from 'lucide-react';
import { AppFrame } from './AppFrame';
import { useInView, useReducedMotion } from '../hooks';
import { C } from '../theme';
import s from '../landing.module.css';

const STEPS = ['Open', 'In progress', 'In review', 'Done'] as const;
const SLA_START = 4 * 3600 - 1;

function fmt(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  return `${h}h ${String(m).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
}

export function OperationsDemo() {
  const [step, setStep] = useState(0);
  const [sla, setSla] = useState(SLA_START);
  const reduced = useReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>();
  const done = step === STEPS.length - 1;

  useEffect(() => {
    if (reduced || !inView || done) return;
    const id = window.setInterval(() => setSla((v) => Math.max(0, v - 7)), 1000);
    return () => window.clearInterval(id);
  }, [reduced, inView, done]);

  const projectPct = 58 + step * 14;

  return (
    <div ref={ref}>
      <AppFrame
        title="Tickets · Project PRJ-218"
        right={
          <button type="button" onClick={() => { setStep(0); setSla(SLA_START); }} className={`inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold ${s.btnGlass}`}>
            <RotateCcw size={12} aria-hidden /> Reset
          </button>
        }
      >
        <div className="rounded-sm p-4" style={{ backgroundColor: C.wash, border: `1px solid ${done ? C.brandBorder : C.line}` }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold" style={{ color: C.inkSoft }}>TKT-1207 · Owner: Meera</p>
              <p className="mt-1 text-base font-bold" style={{ color: C.ink }}>Set up LMS access for the Acme batch</p>
            </div>
            <span className="inline-flex items-center gap-2 rounded-sm px-2 py-1 text-[11px] font-semibold tabular-nums" style={{ backgroundColor: done ? C.brandSoft : 'rgba(241,182,43,0.14)', color: done ? C.brand : '#7A4F00' }}>
              <Timer size={12} aria-hidden /> {done ? 'Closed within SLA' : `SLA ${fmt(sla)}`}
            </span>
          </div>

          <ol className="mt-6 grid grid-cols-4 gap-1" aria-label="Ticket status">
            {STEPS.map((label, i) => {
              const on = i <= step;
              return (
                <li key={label} className="flex flex-col items-center gap-2 text-center">
                  <span className="relative block h-1.5 w-full rounded-full" style={{ backgroundColor: C.line }}>
                    <span className="absolute inset-y-0 left-0 rounded-full transition-all duration-500" style={{ width: on ? '100%' : '0%', backgroundColor: C.brand }} />
                  </span>
                  <span className="text-[11px] font-semibold" style={{ color: on ? C.brand : C.inkSoft }} aria-current={i === step ? 'step' : undefined}>{label}</span>
                </li>
              );
            })}
          </ol>

          <button
            type="button"
            onClick={() => setStep((v) => Math.min(STEPS.length - 1, v + 1))}
            disabled={done}
            className={`mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold ${s.btnPrimary} ${done ? s.burst : ''}`}
          >
            {done ? <><Check size={15} aria-hidden /> Done</> : <>Move to {STEPS[step + 1]} <ArrowRight size={15} aria-hidden /></>}
          </button>
        </div>

        <div className="mt-4 rounded-sm p-4" style={{ backgroundColor: C.wash, border: `1px solid ${C.line}` }}>
          <div className="flex items-center justify-between text-xs font-semibold" style={{ color: C.ink }}>
            <span>Acme · Power BI delivery</span>
            <span className="tabular-nums" style={{ color: C.brand }}>{projectPct}%</span>
          </div>
          <span className="mt-2 block h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: C.line }}>
            <span className="block h-full rounded-full transition-all duration-700" style={{ width: `${projectPct}%`, background: `linear-gradient(90deg, ${C.brand}, ${C.brandBright})` }} />
          </span>
          <p className="mt-2 text-[11px]" style={{ color: C.inkSoft }}>12 tasks · every task has an owner</p>
        </div>
      </AppFrame>
    </div>
  );
}
