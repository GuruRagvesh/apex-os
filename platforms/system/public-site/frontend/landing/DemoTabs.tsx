'use client';

// What the demo dialog shows: the four tabs, and the words and demo of the chosen one.

import { type LucideIcon, Briefcase, Users, Workflow, BrainCircuit, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { BusinessDemo } from './demos/BusinessDemo';
import { WorkforceDemo } from './demos/WorkforceDemo';
import { OperationsDemo } from './demos/OperationsDemo';
import { IntelligenceDemo } from './demos/IntelligenceDemo';
import { Tilt3D } from './Tilt3D';
import { C } from './theme';
import s from './landing.module.css';

type Tab = {
  key: string;
  label: string;
  icon: LucideIcon;
  title: string;
  line: string;
  chips: string[];
  Demo: () => React.JSX.Element;
};

export const TABS: Tab[] = [
  { key: 'business', label: 'Business', icon: Briefcase, title: 'Win the deal. Keep the thread.', line: 'Leads, requirements, trainer sourcing and deals in one pipeline.', chips: ['Leads', 'Requirements', 'Trainers', 'Deals'], Demo: BusinessDemo },
  { key: 'workforce', label: 'Workforce', icon: Users, title: 'People ops, minus the spreadsheet.', line: 'Attendance, leave, approvals and the employee directory.', chips: ['Attendance', 'Leave', 'Approvals', 'Directory'], Demo: WorkforceDemo },
  { key: 'operations', label: 'Operations', icon: Workflow, title: 'Every task has an owner.', line: 'Tickets, projects and SLAs that keep delivery on time.', chips: ['Tickets', 'Projects', 'SLAs', 'Assets'], Demo: OperationsDemo },
  { key: 'intelligence', label: 'Intelligence', icon: BrainCircuit, title: 'Know before you ask.', line: 'Role-based dashboards and AI that does the busywork, not the deciding.', chips: ['Dashboards', 'Reports', 'AI digest', 'Insights'], Demo: IntelligenceDemo },
];

export function DemoTabs({ active, onChange }: { active: number; onChange: (i: number) => void }) {
  const tab = TABS[active];

  return (
    <div>
      <div
        role="tablist"
        aria-label="Demo categories"
        className={`relative mx-auto grid max-w-2xl grid-cols-4 gap-1 rounded-full p-1 ${s.glassTrack}`}
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowLeft: TABS.length - 1 }[e.key];
          if (!by) return;
          const next = (active + by) % TABS.length;
          onChange(next);
          (e.currentTarget.children[next] as HTMLElement).focus();
        }}
      >
        {TABS.map((t, i) => {
          const Icon = t.icon;
          const on = i === active;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`demo-tab-${t.key}`}
              aria-selected={on}
              aria-controls="demo-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(i)}
              className={`flex flex-col items-center gap-1 px-1 py-2 text-[11px] font-semibold sm:flex-row sm:justify-center sm:gap-2 sm:text-sm ${on ? s.btnPrimary : s.btnIdle}`}
            >
              <Icon size={17} aria-hidden /> {t.label}
            </button>
          );
        })}
      </div>

      <div id="demo-panel" role="tabpanel" aria-labelledby={`demo-tab-${tab.key}`} className="mt-8 grid items-center gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-8">
        <div key={`copy-${tab.key}`} className={`text-left ${s.rise}`}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: C.brand }}>{tab.label}</p>
          <h3 className="mt-2 text-3xl font-black leading-tight tracking-tight md:text-4xl md:leading-[1.2]" style={{ color: C.ink }}>{tab.title}</h3>
          <p className="mt-4 max-w-prose text-base leading-relaxed" style={{ color: C.inkSoft }}>{tab.line}</p>
          <ul className="mt-6 flex flex-wrap gap-2">
            {tab.chips.map((c) => (
              <li key={c} className={`rounded-lg px-4 py-2 text-xs font-semibold`} style={{ color: C.ink, backgroundColor: C.glass, border: `1px solid ${C.line}` }}>{c}</li>
            ))}
          </ul>
          <Link href="/dashboard" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold" style={{ color: C.brand }}>
            Open it in Apex <ArrowRight size={15} aria-hidden />
          </Link>
        </div>
        <Tilt3D max={4} className="w-full">
          <div key={`demo-${tab.key}`} className={s.swingIn}>
            <tab.Demo />
          </div>
        </Tilt3D>
      </div>
    </div>
  );
}
