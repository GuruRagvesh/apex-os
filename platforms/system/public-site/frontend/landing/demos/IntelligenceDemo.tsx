'use client';

import { useState } from 'react';
import { Sparkles, Gauge, FileText, MessageSquare, Mail } from 'lucide-react';
import { AppFrame } from './AppFrame';
import { C } from '../theme';
import s from '../landing.module.css';

const PEOPLE = ['Asha', 'Meera', 'Ravi', 'Kiran', 'Dev'];
const DATA = {
  this: [7, 11, 5, 9, 4],
  last: [9, 6, 8, 5, 7],
};
const AI_CHIPS = [
  { icon: Gauge, label: 'Priority hints' },
  { icon: FileText, label: 'Ticket summaries' },
  { icon: MessageSquare, label: 'Suggestions' },
  { icon: Mail, label: 'Daily digest' },
];

export function IntelligenceDemo() {
  const [week, setWeek] = useState<'this' | 'last'>('this');
  const values = DATA[week];
  const max = 12;
  const busiest = PEOPLE[values.indexOf(Math.max(...values))];

  return (
    <AppFrame
      title="Analytics · Team workload"
      right={
        <div role="group" aria-label="Week" className={`flex rounded-full p-1 ${s.glassTrack}`}>
          {(['this', 'last'] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={week === w}
              onClick={() => setWeek(w)}
              className={`px-3 py-1 text-[11px] font-semibold ${week === w ? s.btnPrimary : s.btnIdle}`}
            >
              {w === 'this' ? 'This week' : 'Last week'}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[1.3fr_1fr]">
        <div className="rounded-sm p-4" style={{ backgroundColor: C.wash, border: `1px solid ${C.line}` }}>
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: C.inkSoft }}>Open tickets per person</p>
          <div className="mt-4 flex h-40 items-end justify-between gap-3" role="img" aria-label={`Open tickets: ${PEOPLE.map((p, i) => `${p} ${values[i]}`).join(', ')}`}>
            {PEOPLE.map((p, i) => (
              <div key={p} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                <span className="text-[11px] font-bold tabular-nums" style={{ color: C.ink }}>{values[i]}</span>
                <span
                  className="block w-full max-w-[34px] rounded-t-md transition-all duration-700"
                  style={{
                    height: `${(values[i] / max) * 100}%`,
                    background: p === busiest ? `linear-gradient(${C.brandBright}, ${C.brand})` : `linear-gradient(${C.barTop}, ${C.bar})`,
                    transitionTimingFunction: 'cubic-bezier(0.34,1.4,0.5,1)',
                  }}
                />
                <span className="text-[10px] font-semibold" style={{ color: C.inkSoft }}>{p}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-sm p-4 text-white" style={{ background: `linear-gradient(150deg, ${C.panelFrom}, ${C.panelTo})` }}>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: C.onBrandSoft }}>
            <Sparkles size={13} aria-hidden /> AI daily digest
          </p>
          <ul key={week} className={`mt-3 space-y-2.5 text-sm ${s.rise}`}>
            <li>{busiest} has the most open tickets today.</li>
            <li>{week === 'this' ? '3 tickets' : '2 tickets'} are close to their SLA.</li>
            <li>{week === 'this' ? '2 approvals' : '4 approvals'} are waiting on managers.</li>
          </ul>
        </div>
      </div>
      <ul className="mt-4 flex flex-wrap gap-2" aria-label="AI in Apex today">
        {AI_CHIPS.map(({ icon: Icon, label }) => (
          <li key={label} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold" style={{ backgroundColor: C.brandSoft, color: C.brand, border: `1px solid ${C.brandBorder}` }}>
            <Icon size={13} aria-hidden /> {label}
          </li>
        ))}
      </ul>
    </AppFrame>
  );
}
