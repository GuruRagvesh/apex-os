'use client';

import { ArrowRight, Check } from 'lucide-react';
import { ROLES, ROLES_INTRO } from './content';
import { CardDeck } from './DemoCards';
import { TABS } from './DemoTabs';
import { C } from './theme';
import s from './landing.module.css';

// One tall card per role: the photo above, the words on blue below. They behave like the Workspace
// cards, but run in from the right, and a click opens the demo that suits the role.

export function RoleCards() {
  return (
    <CardDeck
      className={s.roleDeck}
      head={(
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.brand }}>{ROLES_INTRO.eyebrow}</p>
          <h2 className="mt-2 text-4xl font-black leading-tight tracking-tight md:text-5xl" style={{ color: C.ink }}>{ROLES_INTRO.title}</h2>
        </div>
      )}
      cards={ROLES.map(({ key, label, line, screens, demo }) => ({
        key,
        name: `${label}: ${line} ${ROLES_INTRO.action}`,
        demo: TABS.findIndex((t) => t.key === demo),
        front: (
          <span className={`${s.demoFront} ${s.roleFront}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/brand/roles/${key}.webp`} alt="" loading="lazy" draggable={false} />
            <span className={s.roleWords} style={{ background: `linear-gradient(135deg, ${C.panelFrom}, ${C.panelTo})` }}>
              <span className={s.roleLabel} style={{ color: C.onBrandSoft }}>If you are in {label}</span>
              <b>{line}</b>
              <span className={s.demoTry}>{ROLES_INTRO.action} <ArrowRight size={16} aria-hidden /></span>
            </span>
          </span>
        ),
        back: (
          <span className={s.demoBack} style={{ color: C.ink }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/brand/roles/${key}.webp`} alt="" loading="lazy" draggable={false} />
            <span className={s.demoFacts}>
              <b>{label}</b>
              {screens.map((c) => <span key={c} className={s.demoFact}><Check size={16} strokeWidth={3} color={C.brand} aria-hidden className="shrink-0" /> {c}</span>)}
              <span className={s.demoTry}>{ROLES_INTRO.action} <ArrowRight size={16} aria-hidden /></span>
            </span>
          </span>
        ),
      }))}
    />
  );
}
