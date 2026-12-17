'use client';

import { useEffect, useReducer, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  type LucideIcon,
  Handshake, ClipboardList, FolderKanban, Ticket, BarChart3, Users, Laptop,
} from 'lucide-react';
import { MAP_NODES, type MapNodeId } from './content';
import { useInView, useReducedMotion } from './hooks';
import { useLandingTheme } from './LandingThemeRoot';
import { C, brandA } from './theme';
import s from './landing.module.css';

// The hero wheel: one card per department around the Apex avatar. The avatar
// looks at whichever card is lit and shoots a beam of light through it. A light runs
// round the coloured border line, and the card it is passing is the one that is lit and
// lifted; hovering previews a card and clicking holds it.

// The wheel's light, from the lightest to the darkest shade of the theme.
const LIGHT = { sky: C.cardOnLine, bright: C.brandBright, mid: C.brandMid, deep: C.lightEnd };

const SIZE = 600;
const MID = SIZE / 2;
const R_OUT = 270;
const R_IN = 140;
const R_AVATAR = 102;
const GAP = 9;
const LIFT = 9;
// How long the light takes to pass one card.
const TOUR_MS = 1500;
const COUNT = MAP_NODES.length;
const STEP = 360 / COUNT;

const ICONS: Record<MapNodeId, LucideIcon> = {
  sales: Handshake,
  requirements: ClipboardList,
  projects: FolderKanban,
  tickets: Ticket,
  reports: BarChart3,
  people: Users,
  assets: Laptop,
};

// Clockwise from the top, so each pose faces its own card.
const POSES = ['up', 'upright', 'right', 'downright', 'downleft', 'left', 'upleft'] as const;

// Rounded so server and browser print identical SVG numbers.
const rnd = (n: number) => Math.round(n * 100) / 100;

/** A point at radius r, deg clockwise from the top, measured from the wheel centre. */
const at = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: rnd(r * Math.cos(a)), y: rnd(r * Math.sin(a)) };
};

// Every card is the same shape drawn at the top, with an even gap to its neighbours.
const inset = (r: number) => (Math.asin(GAP / 2 / r) * 180) / Math.PI;
const CARD_PATH = (() => {
  const o = STEP / 2 - inset(R_OUT);
  const i = STEP / 2 - inset(R_IN);
  const [a, b, c, d] = [at(R_OUT, -o), at(R_OUT, o), at(R_IN, i), at(R_IN, -i)];
  return `M${a.x} ${a.y} A${R_OUT} ${R_OUT} 0 0 1 ${b.x} ${b.y} L${c.x} ${c.y} A${R_IN} ${R_IN} 0 0 0 ${d.x} ${d.y} Z`;
})();
// Two faces cut across a card, as on a crystal, and the edge between them.
const FACET_LIGHT = `M${-R_OUT} ${-R_OUT} H-12 L-62 ${-R_IN + 30} H${-R_OUT} Z`;
const FACET_SHADE = `M${R_OUT} ${-R_OUT * 0.86} L-38 ${-R_IN + 12} H${R_OUT} Z`;
const FACET_EDGE = `M-12 ${-R_OUT} L-62 ${-R_IN + 30}`;
const R_LINE = R_OUT + LIFT + 5;
// The light on the border: an arc whose tail fades out behind its bright head.
const COMET_PATH = (() => {
  const a = at(R_LINE, -38);
  const b = at(R_LINE, 38);
  return `M${a.x} ${a.y} A${R_LINE} ${R_LINE} 0 0 1 ${b.x} ${b.y}`;
})();
const COMET_HEAD = at(R_LINE, 38);
// Turned so that at the start of a lap the head is just entering the first card.
const COMET_START = rnd(-38 - STEP / 2);

// Sparks thrown from the avatar: sideways drift, distance, size, delay (ms), colour.
const SPARKS = [
  { x: 0, d: 250, r: 5, t: 0, c: LIGHT.sky },
  { x: -26, d: 216, r: 3.5, t: 40, c: LIGHT.bright },
  { x: 28, d: 226, r: 3.5, t: 70, c: LIGHT.sky },
  { x: -48, d: 238, r: 2.5, t: 110, c: LIGHT.sky },
  { x: 50, d: 206, r: 2.5, t: 130, c: LIGHT.bright },
  { x: -10, d: 190, r: 3, t: 170, c: LIGHT.bright },
  { x: 14, d: 244, r: 2.5, t: 200, c: LIGHT.sky },
];

type State = { shown: number; hover: boolean; pinned: number | null };
type Action = { type: 'tour'; i: number } | { type: 'hover'; i: number } | { type: 'leave' } | { type: 'press'; i: number };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'tour':
      return { ...state, shown: action.i };
    case 'hover':
      return { ...state, shown: action.i, hover: true };
    case 'leave':
      return { ...state, shown: state.pinned ?? state.shown, hover: false };
    case 'press':
      return { ...state, shown: action.i, pinned: state.pinned === action.i ? null : action.i };
  }
}

export function IntroWheel() {
  const theme = useLandingTheme();
  const reduced = useReducedMotion();
  const [wrapRef, inView] = useInView<HTMLDivElement>('80px');
  const [{ shown, hover, pinned }, dispatch] = useReducer(reducer, { shown: 0, hover: false, pinned: null });
  const touring = inView && !reduced && !hover && pinned === null;

  // The light's own clock says which card it is on, so the two can never drift apart.
  const comet = useRef<SVGGElement>(null);
  useEffect(() => {
    if (!touring) return;
    let id = 0;
    const follow = () => {
      const ms = Number(comet.current?.getAnimations?.()[0]?.currentTime ?? performance.now());
      dispatch({ type: 'tour', i: Math.floor(ms / TOUR_MS) % COUNT });
      id = window.setTimeout(follow, TOUR_MS - (ms % TOUR_MS) + 1);
    };
    id = window.setTimeout(follow, 0);
    return () => window.clearTimeout(id);
  }, [touring]);

  const onKey = (e: ReactKeyboardEvent, i: number) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    dispatch({ type: 'press', i });
  };

  const node = MAP_NODES[shown];

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative w-full">
        {/* disc the cards sit on */}
        <div aria-hidden className={`absolute inset-[2.5%] rounded-full ${s.wheelDisc}`} style={{ backgroundColor: C.paper, boxShadow: `0 30px 70px -20px ${brandA(0.3)}` }} />
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="relative h-auto w-full select-none overflow-visible"
        role="group"
        aria-label="What Apex connects"
        onPointerLeave={() => dispatch({ type: 'leave' })}
      >
        <defs>
          <radialGradient id="apx-card" gradientUnits="userSpaceOnUse" cx="0" cy="0" r={R_OUT}>
            <stop offset="50%" stopColor={C.card} stopOpacity={0.75} />
            <stop offset="100%" stopColor={C.cardEdge} stopOpacity={0.75} />
          </radialGradient>
          <radialGradient id="apx-card-on" gradientUnits="userSpaceOnUse" cx="0" cy="0" r={R_OUT}>
            <stop offset="50%" stopColor={C.cardOn} />
            <stop offset="100%" stopColor={C.cardOnDeep} />
          </radialGradient>
          <radialGradient id="apx-glow">
            <stop offset="0%" stopColor={LIGHT.sky} stopOpacity={0.95} />
            <stop offset="50%" stopColor={LIGHT.bright} stopOpacity={0.85} />
            <stop offset="100%" stopColor={LIGHT.mid} stopOpacity={0} />
          </radialGradient>
          <linearGradient id="apx-line" gradientUnits="userSpaceOnUse" x1={-R_LINE} y1={-R_LINE} x2={R_LINE} y2={R_LINE}>
            <stop offset="15%" stopColor={LIGHT.sky} />
            <stop offset="50%" stopColor={LIGHT.bright} />
            <stop offset="85%" stopColor={LIGHT.mid} />
          </linearGradient>
          <linearGradient id="apx-comet" gradientUnits="userSpaceOnUse" x1={-COMET_HEAD.x} y1={0} x2={COMET_HEAD.x} y2={0}>
            <stop offset="0%" stopColor={LIGHT.sky} stopOpacity={0} />
            <stop offset="35%" stopColor={LIGHT.sky} />
            <stop offset="65%" stopColor={LIGHT.bright} />
            <stop offset="100%" stopColor={LIGHT.deep} />
          </linearGradient>
          <linearGradient id="apx-beam" gradientUnits="userSpaceOnUse" x1={0} y1={-R_AVATAR} x2={0} y2={-R_OUT}>
            <stop offset="0%" stopColor={LIGHT.sky} />
            <stop offset="45%" stopColor={LIGHT.bright} stopOpacity={0.9} />
            <stop offset="100%" stopColor={LIGHT.deep} stopOpacity={0.3} />
          </linearGradient>
          <clipPath id="apx-card-clip"><path d={CARD_PATH} /></clipPath>
          <clipPath id="apx-avatar"><circle r={R_AVATAR} /></clipPath>
        </defs>

        <g transform={`translate(${MID} ${MID})`}>
          <circle r={R_LINE} fill="none" stroke="url(#apx-line)" strokeWidth={2} strokeOpacity={0.6} />

          {MAP_NODES.map((n, i) => {
            const on = i === shown;
            const deg = i * STEP;
            const Icon = ICONS[n.id];
            const mid = at((R_IN + R_OUT) / 2 + 3, deg);
            const badge = at(R_OUT - 21, deg + STEP / 2 - 8);
            const lift = at(LIFT, deg);
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                aria-label={`${n.label}: ${n.line}`}
                aria-pressed={pinned === i}
                className={`${s.wheelCard} ${on ? s.wheelCardOn : ''}`}
                style={{ transform: on ? `translate(${lift.x}px, ${lift.y}px)` : 'translate(0px, 0px)' }}
                onPointerEnter={(e) => { if (e.pointerType !== 'touch') dispatch({ type: 'hover', i }); }}
                onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) dispatch({ type: 'hover', i }); }}
                onBlur={() => dispatch({ type: 'leave' })}
                onClick={() => dispatch({ type: 'press', i })}
                onKeyDown={(e) => onKey(e, i)}
              >
                <g transform={`rotate(${rnd(deg)})`}>
                  <path d={CARD_PATH} fill="url(#apx-card)" stroke={C.edge} strokeWidth={1.5} />
                  <path d={CARD_PATH} fill="url(#apx-card-on)" stroke={C.cardOnLine} strokeWidth={1.5} className={s.wheelFill} />
                  <g clipPath="url(#apx-card-clip)" aria-hidden>
                    <path d={FACET_LIGHT} fill={C.facetLight} />
                    <path d={FACET_SHADE} fill={C.facetShade} />
                    <path d={FACET_EDGE} stroke={C.facetEdge} strokeWidth={1.2} />
                  </g>
                  {on && (
                    <g clipPath="url(#apx-card-clip)" className={s.sparks}>
                      <circle r={74} fill="url(#apx-glow)" className={s.shot} style={{ ['--from']: `${-R_AVATAR + 20}px`, ['--to']: `${-R_OUT - 60}px` } as CSSProperties} />
                    </g>
                  )}
                </g>
                <g className={s.wheelText}>
                  <Icon x={mid.x - 12} y={mid.y - 25} width={24} height={24} strokeWidth={1.8} aria-hidden />
                  <text x={mid.x} y={mid.y + 19} textAnchor="middle" fontSize={15.5} fontWeight={600} fill="currentColor">{n.label}</text>
                </g>
                <circle cx={badge.x} cy={badge.y} r={10} className={s.wheelBadge} />
                <text x={badge.x} y={badge.y + 4} textAnchor="middle" fontSize={11} fontWeight={600} className={s.wheelBadgeText} aria-hidden>{i + 1}</text>
              </g>
            );
          })}

          {/* one flash for every card: the key restarts it */}
          <g key={shown} transform={`rotate(${rnd(shown * STEP)})`} className={s.sparks} aria-hidden>
            <path d={`M-9 ${-R_AVATAR} L-40 ${-R_OUT} L40 ${-R_OUT} L9 ${-R_AVATAR} Z`} fill="url(#apx-beam)" className={s.beam} />
            {SPARKS.map((p, i) => (
              <circle key={i} r={p.r} fill={p.c} className={s.spark} style={{ ['--x']: `${p.x}px`, ['--from']: `${-R_AVATAR}px`, ['--to']: `${-p.d}px`, animationDelay: `${p.t}ms` } as CSSProperties} />
            ))}
          </g>

          {/* the light that runs round the border line */}
          <g transform={`rotate(${COMET_START})`} aria-hidden>
            <g ref={comet} className={s.comet} style={{ animationDuration: `${TOUR_MS * COUNT}ms` }}>
              <path d={COMET_PATH} fill="none" stroke="url(#apx-comet)" strokeWidth={5} strokeLinecap="round" />
              <circle cx={COMET_HEAD.x} cy={COMET_HEAD.y} r={10} fill={LIGHT.bright} opacity={0.4} />
              <circle cx={COMET_HEAD.x} cy={COMET_HEAD.y} r={4} fill={C.white} />
            </g>
          </g>

          {/* avatar: one picture per direction, crossfaded */}
          <g className="pointer-events-none" aria-hidden>
            <circle r={R_AVATAR} fill={C.avatarBg} />
            <g clipPath="url(#apx-avatar)">
              {POSES.map((pose, i) => (
                <image
                  key={pose}
                  href={`/brand/avatar/${theme}/${pose}.webp`}
                  x={-R_AVATAR}
                  y={-R_AVATAR}
                  width={R_AVATAR * 2}
                  height={R_AVATAR * 2}
                  className={s.wheelPose}
                  style={{ opacity: i === shown ? 1 : 0 }}
                />
              ))}
            </g>
            <circle r={R_AVATAR} fill="none" stroke={C.brand} strokeWidth={4} />
            <rect x={-90} y={60} width={180} height={47} rx={16} fill={C.brandDark} stroke={C.plateLine} strokeWidth={1} />
            <text y={80} textAnchor="middle" fontSize={16} fontWeight={700} fill="#FFFFFF">{node.label}</text>
            <text y={97} textAnchor="middle" fontSize={12} fill={C.onBrandSoft}>{node.tag}</text>
          </g>
        </g>
      </svg>
      </div>

      <p className="mt-4 text-center text-sm" style={{ color: C.ink }}>
        <span className="font-semibold" style={{ color: C.brand }}>{node.label}.</span> {node.line}
      </p>
    </div>
  );
}
