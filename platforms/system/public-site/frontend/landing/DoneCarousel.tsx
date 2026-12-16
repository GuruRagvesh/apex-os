'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import {
  CalendarDays, ChartColumn, ClipboardList, FolderKanban, ListChecks, Pause, PhoneCall, Play, ShieldCheck, type LucideIcon,
} from 'lucide-react';
import { FLOW } from './content';
import { useInView, useReducedMotion } from './hooks';
import { glide, land, mix, num, part } from './motion';
import { ACCENT, C } from './theme';
import s from './landing.module.css';

// The features of Apex in a ring. One after another each comes to the front and is marked
// Done, then moves back to let the next one in. It plays by itself and loops, and a pill
// brings its own card forward. With reduced motion the chosen card stands at the front, done.

type Accent = keyof typeof ACCENT;
const LOOK: { icon: LucideIcon; accent: Accent }[] = [
  { icon: PhoneCall, accent: 'orange' },
  { icon: ClipboardList, accent: 'blue' },
  { icon: FolderKanban, accent: 'green' },
  { icon: ShieldCheck, accent: 'purple' },
  { icon: ListChecks, accent: 'yellow' },
  { icon: CalendarDays, accent: 'red' },
  { icon: ChartColumn, accent: 'orange' },
];
const COUNT = LOOK.length;

// Seconds each card has: moving in, being read, then marked Done.
const TURN = 2.8;
const MOVE = 0.8;
const MARK = 1.3;
const LENGTH = TURN * COUNT;
/** How far a finger must slide to change the card, in pixels. */
const SWIPE = 40;

/** Distance from the front card: how far out (in card widths), how large, how visible. */
const DEPTH = [
  { at: 0, x: 0, scale: 1, opacity: 1 },
  { at: 1, x: 0.72, scale: 0.7, opacity: 1 },
  { at: 2, x: 1.19, scale: 0.53, opacity: 1 },
  { at: 3, x: 1.5, scale: 0.4, opacity: 1 },
  // Where a card leaves one end of the ring and joins the other, unseen.
  { at: 3.5, x: 1.55, scale: 0.34, opacity: 0 },
];

function depth(away: number) {
  const i = Math.max(1, DEPTH.findIndex((d) => d.at >= away));
  const a = DEPTH[i - 1];
  const b = DEPTH[i];
  const p = part(away, a.at, b.at);
  return { x: mix(a.x, b.x, p), scale: mix(a.scale, b.scale, p), opacity: mix(a.opacity, b.opacity, p) };
}

/** How far card i is from the front: -3.5 (left end of the ring) to 3.5 (right end). */
const offset = (i: number, turned: number) => ((((i - turned + COUNT / 2) % COUNT) + COUNT) % COUNT) - COUNT / 2;

/** Every moving style at t seconds. The front card comes in from the next place, or after a pill from `from`. */
function frame(t: number, from?: number) {
  const front = Math.floor(t / TURN) % COUNT;
  const local = t % TURN;
  const turned = mix(from ?? front - 1, front, glide(part(local, 0, MOVE)));
  // The badge draws its outline and then its tick, pops larger, and leaves as the next card moves in.
  const shown = part(local, MARK, MARK + 0.15) * (1 - part(local, TURN - 0.2, TURN));
  const size = mix(0.8, 1, land(part(local, MARK, MARK + 0.35))) + 0.14 * land(part(local, MARK + 0.45, MARK + 0.75));
  return {
    front,
    turned,
    cards: LOOK.map((_, i) => {
      const d = offset(i, turned);
      const { x, scale, opacity } = depth(Math.abs(d));
      const mine = i === front;
      return {
        card: {
          opacity: num(opacity),
          transform: `translate(-50%, -50%) translateX(${num(Math.sign(d) * x * 100)}%) scale(${num(scale)})`,
          'z-index': 100 - Math.round(Math.abs(d) * 20),
        },
        // Cards at the back are slightly dimmed, and so is the front one behind its badge.
        dim: { opacity: num(Math.max(0.3 * Math.min(1, Math.abs(d)), mine ? shown * 0.45 : 0)) },
        text: { opacity: num(mine ? 1 - shown : 1) },
        badge: {
          opacity: num(mine ? shown : 0),
          transform: `translate(-50%, -50%) scale(${num(mine ? size : 0.8)})`,
          '--edge': `${num(mine ? 1 - glide(part(local, MARK, MARK + 0.4)) : 1)}`,
          '--draw': `${num(mine ? 1 - part(local, MARK + 0.3, MARK + 0.5) : 1)}`,
        },
      };
    }),
    steps: LOOK.map((_, i) => ({ opacity: i === front ? 1 : 0 })),
  };
}
/** The first card, just arrived at the front. */
const START_AT = MOVE;
const START = frame(START_AT);
const PARTS = ['dim', 'text', 'badge'] as const;

/** React spells z-index its own way; the painter writes real CSS names. */
const inline = ({ 'z-index': zIndex, ...rest }: (typeof START)['cards'][number]['card']): CSSProperties => ({ ...rest, zIndex });

export function DoneCarousel() {
  const still = useReducedMotion();
  const [root, inView] = useInView<HTMLDivElement>();
  const [paused, setPaused] = useState(false);
  const [chosen, setChosen] = useState(0);
  const clock = useRef(START_AT);
  const jump = useRef<{ to: number; from: number } | null>(null);
  const now = () => frame(clock.current, jump.current?.from);

  /** Brings card i to the front the short way round, then carries on from there. */
  const show = (i: number) => {
    setChosen(i);
    const { front, turned } = now();
    if (front !== i) {
      jump.current = { to: i, from: i - offset(i, turned) };
      clock.current = i * TURN;
    }
    setPaused(false);
  };

  // Swiping left brings the next card, right the one before.
  const touch = useRef<number | null>(null);
  const release = (e: PointerEvent) => {
    const moved = touch.current === null ? 0 : e.clientX - touch.current;
    touch.current = null;
    if (Math.abs(moved) < SWIPE) return;
    const front = still ? chosen : now().front;
    show((front + (moved < 0 ? 1 : COUNT - 1)) % COUNT);
  };

  useEffect(() => {
    const el = root.current;
    if (still || paused || !inView || !el) return;
    const all = (within: HTMLElement, name: string) => Array.from(within.querySelectorAll<HTMLElement>(`[data-move="${name}"]`));
    const cards = all(el, 'card').map((card) => ({ card, inside: PARTS.map((name) => [name, all(card, name)[0]] as const) }));
    const steps = all(el, 'step');
    const put = (node: HTMLElement | undefined, style: Record<string, string | number>) => {
      if (node) for (const [k, v] of Object.entries(style)) node.style.setProperty(k, String(v));
    };

    let last = 0;
    let raf = requestAnimationFrame(function tick(time) {
      // Capped, so a tab coming back from the background carries on where it was.
      if (last) clock.current = (clock.current + Math.min(0.1, (time - last) / 1000)) % LENGTH;
      last = time;
      if (jump.current && Math.floor(clock.current / TURN) !== jump.current.to) jump.current = null;
      const f = frame(clock.current, jump.current?.from);
      cards.forEach(({ card, inside }, i) => {
        put(card, f.cards[i].card);
        inside.forEach(([name, node]) => put(node, f.cards[i][name]));
      });
      f.steps.forEach((style, i) => {
        put(steps[i], style);
        steps[i].parentElement?.setAttribute('aria-current', String(i === f.front));
      });
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [still, inView, paused, root]);

  const f = still ? frame(chosen * TURN + MARK + 1) : START;
  return (
    <div>
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: C.brand }}>{FLOW.eyebrow}</p>
        <h2 className={s.flowTitle} style={{ color: C.ink }}>Get it <span style={{ color: C.brandMid }}>done</span> with Apex.</h2>
        <p className={s.flowSub} style={{ color: C.inkSoft }}>{FLOW.body}</p>
      </div>
      <div ref={root} className={s.ringWrap} data-run={inView && !paused}>
        <div
          role="img"
          aria-label={FLOW.picture}
          className={s.ring}
          onPointerDown={(e) => { touch.current = e.clientX; }}
          onPointerUp={release}
          onPointerCancel={() => { touch.current = null; }}
        >
          {LOOK.map(({ icon: Icon, accent }, i) => {
            const { name, line, status, outcome } = FLOW.cards[i];
            const tone = ACCENT[accent];
            const m = f.cards[i];
            return (
              <div key={name} data-move="card" className={s.ringCard} style={{ ...inline(m.card), backgroundColor: C.brandDark }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <span className={s.ringPhotoBox}><img src={`/brand/features/${name.toLowerCase()}.webp`} alt="" loading="lazy" draggable={false} className={s.ringPhoto} /></span>
                <div className={s.ringFace}>
                  <div data-move="text" className={s.ringText} style={m.text}>
                    <div className={s.ringTop}>
                      <span className={s.ringIcon} style={{ backgroundColor: tone.bg, color: tone.fg }}><Icon size="1.5em" /></span>
                      <span className={s.ringStatus}>{status}</span>
                    </div>
                    <div>
                      <span className={s.ringName}>{name}</span>
                      <span className={s.ringLine}>{line}</span>
                    </div>
                  </div>
                  <span data-move="dim" className={s.ringDim} style={{ ...m.dim, backgroundColor: C.brandDark }} />
                  <div data-move="badge" className={s.ringDone} style={m.badge as CSSProperties}>
                    <span className={s.ringBadge}>
                      <svg aria-hidden className={s.ringEdge} fill="none" stroke="currentColor"><rect width="100%" height="100%" rx="0.4em" pathLength={1} /></svg>
                      <svg viewBox="0 0 24 24" className={s.ringCheck} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M7 12.5l3.5 3.5 6.5-7.5" pathLength={1} className={s.ringDraw} />
                      </svg>
                      {FLOW.done}
                    </span>
                    <span className={s.ringOutcome}>{outcome}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <ul className={s.ringSteps}>
          {LOOK.map(({ icon: Icon }, i) => (
            <li key={FLOW.cards[i].name}>
              <button type="button" onClick={() => show(i)} aria-current={i === f.front} className={s.ringPill} style={{ color: C.ink }}>
                <span aria-hidden data-move="step" style={f.steps[i]} />
                <Icon size={16} aria-hidden />
                {FLOW.cards[i].name}
              </button>
            </li>
          ))}
        </ul>
        {!still && (
          <button
            type="button"
            aria-label={paused ? 'Play animation' : 'Pause animation'}
            onClick={() => setPaused((p) => !p)}
            className={`${s.ringButton} ${s.btnGlass}`}
          >
            {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
          </button>
        )}
      </div>
    </div>
  );
}
