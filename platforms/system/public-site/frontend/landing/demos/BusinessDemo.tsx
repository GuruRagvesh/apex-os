'use client';

import { useState, type DragEvent } from 'react';
import { ArrowRight, RotateCcw, Trophy } from 'lucide-react';
import { AppFrame } from './AppFrame';
import { C, brandA } from '../theme';
import s from '../landing.module.css';

const STAGES = ['New', 'Qualified', 'Proposal', 'Won'] as const;
type Lead = { id: string; company: string; need: string; stage: number };
const START: Lead[] = [
  { id: 'l1', company: 'Acme Corp', need: 'Power BI · 40 seats', stage: 0 },
  { id: 'l2', company: 'Northwind', need: 'Leadership workshop', stage: 1 },
  { id: 'l3', company: 'Globex', need: 'Python bootcamp', stage: 0 },
];

export function BusinessDemo() {
  const [leads, setLeads] = useState(START);
  const [over, setOver] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<string | null>(null);

  const move = (id: string, stage: number) => {
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, stage } : l)));
    const lead = leads.find((l) => l.id === id);
    if (stage === STAGES.length - 1 && lead) setLastWon(lead.company);
  };
  const onDrop = (e: DragEvent, stage: number) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    if (id) move(id, stage);
    setOver(null);
  };

  return (
    <AppFrame
      title="Sales CRM · Pipeline"
      right={
        <button type="button" onClick={() => { setLeads(START); setLastWon(null); }} className={`inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold ${s.btnGlass}`}>
          <RotateCcw size={12} aria-hidden /> Reset
        </button>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STAGES.map((stage, si) => (
          <div
            key={stage}
            onDragOver={(e) => { e.preventDefault(); setOver(si); }}
            onDragLeave={() => setOver((o) => (o === si ? null : o))}
            onDrop={(e) => onDrop(e, si)}
            className="min-h-[150px] rounded-[12px] p-2 transition-colors"
            style={{ backgroundColor: over === si ? brandA(0.1) : C.wash, border: `1px dashed ${over === si ? C.brand : C.line}` }}
          >
            <p className="mb-2 flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider" style={{ color: si === 3 ? C.brand : C.inkSoft }}>
              {stage}
              <span className="tabular-nums">{leads.filter((l) => l.stage === si).length}</span>
            </p>
            <div className="space-y-2">
              {leads.filter((l) => l.stage === si).map((l) => (
                <div
                  key={l.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', l.id)}
                  className={`cursor-grab rounded-[4px] p-2 active:cursor-grabbing ${s.rise} ${si === 3 ? s.burst : ''}`}
                  style={{ backgroundColor: C.raised, border: `1px solid ${si === 3 ? C.brandBorder : C.line}`, boxShadow: `0 2px 8px ${brandA(0.1)}` }}
                >
                  <p className="text-xs font-bold" style={{ color: C.ink }}>{l.company}</p>
                  <p className="text-[11px]" style={{ color: C.inkSoft }}>{l.need}</p>
                  {si < 3 ? (
                    <button
                      type="button"
                      onClick={() => move(l.id, si + 1)}
                      className={`mt-2 inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold ${s.btnPrimary}`}
                      aria-label={`Move ${l.company} to ${STAGES[si + 1]}`}
                    >
                      {STAGES[si + 1]} <ArrowRight size={11} aria-hidden />
                    </button>
                  ) : (
                    <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: C.brand }}>
                      <Trophy size={12} aria-hidden /> Won
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 min-h-[20px] text-sm font-semibold" style={{ color: lastWon ? C.brand : C.inkSoft }} aria-live="polite">
        {lastWon ? `${lastWon} won. Ready to hand to delivery.` : 'Drag a card, or tap its button, to move it along.'}
      </p>
    </AppFrame>
  );
}
