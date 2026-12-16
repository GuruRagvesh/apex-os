'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowRight, BarChart3, Check, ChevronDown, ClipboardCheck, ClipboardList, FolderKanban, House, MousePointer2, PackageCheck, Pause, PhoneCall, Play, Plus,
  ShieldCheck, Ticket, Users, type LucideIcon,
} from 'lucide-react';
import { DEAL } from './content';
import { useInView, useReducedMotion } from './hooks';
import { useLandingTheme } from './LandingThemeRoot';
import { Person } from './Person';
import { ApexMark } from './SiteNav';
import { ACCENT, C } from './theme';
import s from './landing.module.css';

// One deal told in eight scenes inside one app window, with a square photo of the moment at
// its corner. It plays by itself and loops; the steps jump to a scene. Every movement is a CSS
// animation that ends on the element's normal look, so pausing freezes them all at once and
// reduced motion simply shows each scene finished. Names and numbers are sample data.

type Accent = keyof typeof ACCENT;
const at = (seconds: number) => ({ '--d': `${seconds}s` }) as CSSProperties;

const SCENES: { icon: LucideIcon; rail: number; status: string; tone: Accent; Scene: () => ReactNode }[] = [
  { icon: PhoneCall, rail: 1, status: 'New lead', tone: 'orange', Scene: Enquiry },
  { icon: ClipboardList, rail: 2, status: 'Requirement', tone: 'purple', Scene: Requirement },
  { icon: FolderKanban, rail: 3, status: 'Active', tone: 'blue', Scene: Project },
  { icon: Ticket, rail: 4, status: 'In progress', tone: 'yellow', Scene: NewTicket },
  { icon: ClipboardCheck, rail: 4, status: 'Under review', tone: 'purple', Scene: Review },
  { icon: ShieldCheck, rail: 4, status: 'Approved', tone: 'green', Scene: Approved },
  { icon: PackageCheck, rail: 3, status: 'Delivered', tone: 'green', Scene: Delivered },
  { icon: BarChart3, rail: 5, status: 'Delivered', tone: 'green', Scene: Analytics },
];
const VIEWS = ['Overview', 'Table', 'Timeline'];
const RAIL: LucideIcon[] = [House, Users, ClipboardList, FolderKanban, Ticket, BarChart3];

export function FollowOneDeal() {
  const still = useReducedMotion();
  const [root, inView] = useInView<HTMLDivElement>();
  const [paused, setPaused] = useState(false);
  // The scene before stays a moment longer, to fade out under the new one.
  const [{ step, before }, setAt] = useState({ step: 0, before: -1 });
  const go = (i: number) => setAt((a) => (a.step === i ? a : { step: i, before: a.step }));
  const now = DEAL.steps[step];
  const { status, tone, rail } = SCENES[step];

  return (
    <div ref={root} className={s.deal} data-run={inView && !paused} data-still={still} style={{ '--len': `${now.seconds}s` } as CSSProperties}>
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: C.brand }}>{DEAL.eyebrow}</p>
        <h2 className={s.dealTitle} style={{ color: C.ink }}>Follow one deal. Never lose the <span style={{ color: C.brandMid }}>thread.</span></h2>
      </div>

      <div className={s.dealBody}>
        <div className={s.dealText}>
          <ol className={s.dealSteps}>
            {SCENES.map(({ icon: Icon }, i) => (
              <li key={DEAL.steps[i].name} data-on={i === step} data-done={i < step}>
                <button type="button" aria-label={DEAL.steps[i].name} aria-current={i === step} onClick={() => go(i)}>
                  <span aria-hidden className={s.dealDot}><Icon size="1.15em" /></span>
                  {DEAL.steps[i].name}
                </button>
                {i === step && <p className={s.dealNote} style={{ color: C.inkSoft }}>{now.line}</p>}
                {i < SCENES.length - 1 && <ZigLine />}
                {i < SCENES.length - 1 && i <= step && <ZigLine filled />}
                {i === step && !still && <span aria-hidden data-testid="timer" className={s.dealTimer} onAnimationEnd={() => go((i + 1) % SCENES.length)} />}
              </li>
            ))}
          </ol>
          <div key={step} className={s.dealCaption}>
            <p className={s.dealStep} style={{ color: C.brand }}>Step {step + 1} of {SCENES.length}</p>
            <h3 className={s.dealStepTitle} style={{ color: C.ink }}>{now.title}</h3>
            <p className={s.dealLine} style={{ color: C.inkSoft }}>{now.line}</p>
          </div>
        </div>

        <div className={s.dealStage}>
          <div role="img" aria-label={DEAL.picture} className={s.dealWindow}>
            <div className={s.dealRail} style={{ borderColor: C.divider, color: C.inkSoft }}>
              <ApexMark size={26} />
              {RAIL.map((Icon, i) => <span key={i} data-on={i === rail} className={s.dealRailItem}><Icon size="1.25em" /></span>)}
            </div>
            <div className={s.dealMain}>
              <div className={s.dealBar} style={{ borderColor: C.divider, color: C.ink }}>
                <FolderKanban size="1.4em" color={C.brand} className="shrink-0" />
                <span className={s.dealName}>{DEAL.project}</span>
                <Status key={step} tone={tone} pop>{status}</Status>
              </div>
              <div className={s.dealViews} style={{ borderColor: C.divider, color: C.inkSoft }}>
                {VIEWS.map((v, i) => <span key={v} data-on={i === 0}>{v}</span>)}
                <span className={s.dealTeam}>{[0, 2, 3].map((i) => <Person key={i} i={i} size="1.7em" />)}</span>
              </div>
              <div className={s.dealCanvas}>
                {SCENES.map(({ Scene }, i) => (i === step || i === before) && (
                  <div key={i} data-on={i === step} className={s.dealScene} style={{ color: C.ink }}>
                    <Scene />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className={s.dealPhoto} style={{ borderColor: C.white }}>
            {DEAL.steps.map(({ photo }, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={photo} src={`/brand/deal/${photo}.webp`} alt="" loading="lazy" data-on={i === step} data-was={i === before} />
            ))}
          </div>
          {!still && (
            <button type="button" aria-label={paused ? 'Play animation' : 'Pause animation'} onClick={() => setPaused((p) => !p)} className={`${s.dealPause} ${s.btnGlass}`}>
              {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
            </button>
          )}
        </div>
        <a href="#contact" className={s.dealStart}>Get started <ArrowRight size={18} aria-hidden /></a>
      </div>
    </div>
  );
}

/** The bend from one step to the next; the filled one is drawn as the scene plays. */
function ZigLine({ filled }: { filled?: boolean }) {
  return (
    <span aria-hidden className={s.dealZig} data-filled={filled}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth={3}>
        <path d="M0 0C0 60 100 40 100 100" vectorEffect="non-scaling-stroke" />
      </svg>
    </span>
  );
}

/* ---------- the pieces scenes are made of ---------- */

function Status({ tone, pop, children }: { tone: Accent; pop?: boolean; children: ReactNode }) {
  return <span className={`${s.dealStatus} ${pop ? s.dealPop : ''}`} style={{ backgroundColor: ACCENT[tone].bg, color: ACCENT[tone].fg }}>{children}</span>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.dealField}>
      <span style={{ color: C.inkSoft }}>{label}</span>
      <div style={{ borderColor: C.line }}>{children}</div>
    </div>
  );
}

const Typed = ({ d, children }: { d: number; children: string }) => <span className={s.dealTyped} style={at(d)}>{children}</span>;

const SOLID = { green: '#15803D', orange: '#B45309', blue: '#1D5FC4' } as const;
type Row = { name: string; owner: string; status: string; tone: keyof typeof SOLID };

/** A board of work. The new row drops in on top at d seconds and its status changes a little later. */
function Board({ d, first, from, rows }: { d: number; first: Row; from: string; rows: Row[] }) {
  return (
    <div className={s.dealBoard} style={{ borderColor: C.line }}>
      <div className={s.dealBoardHead} style={{ color: C.inkSoft }}><span>Name</span><span>Owner</span><span>Status</span></div>
      {[first, ...rows].map((r, i) => (
        <div key={r.name} className={i === 0 ? s.dealRise : undefined} style={{ ...at(d), borderColor: C.line }}>
          <b>{r.name}</b>
          <span>{r.owner}</span>
          <span className={s.dealCell} style={{ backgroundColor: SOLID[r.tone] }}>
            <span className={i === 0 ? s.dealRise : undefined} style={at(d + 1.4)}>{r.status}</span>
            {i === 0 && <span className={s.dealCellFrom} style={{ ...at(d + 1.2), backgroundColor: SOLID.orange }}>{from}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** A button the cursor glides to and clicks at d seconds. */
function Press({ d, icon: Icon, children }: { d: number; icon?: LucideIcon; children: ReactNode }) {
  const theme = useLandingTheme();
  return (
    <span className={s.dealPress} style={at(d)}>
      <span className={s.dealButton}>{Icon && <Icon size="1.1em" />}{children}</span>
      <span className={s.dealCursor}>
        <MousePointer2 size="1.7em" fill={C.brandMid} color={C.white} strokeWidth={1.5} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/brand/avatar/${theme}/upleft.webp`} alt="" style={{ backgroundColor: C.avatarBg }} />
      </span>
    </span>
  );
}

/** Counts up to a number. */
function Count({ to, d }: { to: number; d: number }) {
  const still = useReducedMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (still) return;
    let raf = 0;
    const start = performance.now() + d * 1000;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / 1200));
      setN(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [still, to, d]);
  return <>{still ? to : n}</>;
}

/* ---------- the eight scenes ---------- */

function Enquiry() {
  return (
    <>
      <h4 className={s.dealHead}>Create new lead</h4>
      <div className={s.dealFields}>
        <Field label="Company name"><Typed d={0.7}>HDFC</Typed></Field>
        <Field label="Contact"><Typed d={1.2}>Priya S.</Typed></Field>
        <Field label="Service interest"><Typed d={1.8}>Corporate training</Typed></Field>
        <Field label="Lead source">Phone call</Field>
      </div>
      <div className={s.dealRow}>
        <Press d={3}>Save lead</Press>
        <span className={s.dealRise} style={at(3.3)}><Status tone="green"><Check size="1em" strokeWidth={3} /> Lead saved</Status></span>
      </div>
    </>
  );
}

function Requirement() {
  return (
    <>
      <h4 className={s.dealHead}>Requirements</h4>
      <Press d={0.9} icon={Plus}>New requirement</Press>
      <Board d={1.2} from="New" first={{ name: 'HDFC Training', owner: 'Priya S.', status: 'Captured', tone: 'green' }} rows={[
        { name: 'Excel basics', owner: 'Arjun D.', status: 'Captured', tone: 'green' },
        { name: 'Leadership skills', owner: 'Neha K.', status: 'New', tone: 'orange' },
        { name: 'Safety workshop', owner: 'Rahul M.', status: 'Captured', tone: 'green' },
      ]} />
    </>
  );
}

function Project() {
  return (
    <>
      <h4 className={s.dealHead}>Projects</h4>
      <Press d={0.9} icon={Plus}>New project</Press>
      <Board d={1.2} from="Planned" first={{ name: 'HDFC Training Creation', owner: 'Rahul M.', status: 'Active', tone: 'blue' }} rows={[
        { name: 'Excel basics', owner: 'Arjun D.', status: 'Done', tone: 'green' },
        { name: 'Leadership skills', owner: 'Neha K.', status: 'Planned', tone: 'orange' },
        { name: 'Safety workshop', owner: 'Priya S.', status: 'Active', tone: 'blue' },
      ]} />
    </>
  );
}

function NewTicket() {
  return (
    <>
      <h4 className={s.dealHead}>New ticket</h4>
      <Field label="Title"><Typed d={0.5}>Create training content</Typed></Field>
      <div className="relative w-full">
        <Field label="Project"><span className={s.dealBetween}><Typed d={2.5}>HDFC Training Creation</Typed><ChevronDown size="1.1em" className="shrink-0" /></span></Field>
        <div className={s.dealMenu} style={{ ...at(1.4), borderColor: C.line }}>
          <span>Excel basics</span>
          <span className={s.dealPicked}>HDFC Training Creation <Check size="1.1em" strokeWidth={3} /></span>
        </div>
      </div>
      <Field label="Assigned to"><span className={`${s.dealRow} ${s.dealRise}`} style={at(3.1)}><Person i={2} size="1.7em" /> Neha K.</span></Field>
      <Press d={4.1}>Create ticket</Press>
    </>
  );
}

function Review() {
  return (
    <>
      <h4 className={s.dealHead}>Create training content</h4>
      <div className={s.dealRow}><Person i={2} size="2.2em" /><span>Neha K. sent this for review</span></div>
      <div className={`${s.dealCard} ${s.dealRise} ${s.dealLift}`} style={{ ...at(0.8), borderColor: C.line }}>
        <div className={s.dealRow}><ClipboardCheck size="1.6em" color={C.brand} /><b className={s.dealBig}>Start reviewing?</b></div>
        <span style={{ color: C.inkSoft }}>Read the work, then approve it or send it back.</span>
        <Press d={2.5} icon={Play}>Start review</Press>
      </div>
    </>
  );
}

function Approved() {
  return (
    <>
      <h4 className={s.dealHead}>Create training content</h4>
      <div className={s.dealRow}><Person i={3} size="2.2em" /><span>Arjun D. is reviewing</span></div>
      <Press d={1.5} icon={Check}>Approve and complete</Press>
      <div className={s.dealTrack}>
        <span className={s.dealTrackLine} style={{ backgroundColor: C.line }}><span style={{ ...at(1.8), backgroundColor: C.brand }} /></span>
        {['Open', 'In progress', 'Review', 'Done'].map((name, i) => (
          <span key={name} className={s.dealStop}>
            <span className={i === 3 ? s.dealRise : undefined} style={{ ...at(2.6), backgroundColor: C.brand }}><Check size="1.1em" strokeWidth={3} /></span>
            {name}
          </span>
        ))}
      </div>
    </>
  );
}

function Delivered() {
  return (
    <>
      <div aria-hidden className={s.dealSoft}><Project /></div>
      <div className={`${s.dealCard} ${s.dealLift} ${s.dealPopUp}`} style={{ ...at(0.5), borderColor: C.line }}>
        <svg viewBox="0 0 24 24" className={s.dealTick} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={{ color: ACCENT.green.fg }}>
          <circle cx="12" cy="12" r="10.5" pathLength={1} style={at(0.8)} />
          <path d="M7 12.5l3.5 3.5 6.5-7.5" pathLength={1} style={at(1.4)} />
        </svg>
        <b className={s.dealBig}>Project delivered</b>
        <span style={{ color: C.inkSoft }}>HDFC Training Creation</span>
      </div>
    </>
  );
}

const BARS = [28, 44, 60, 52, 78, 96];
function Analytics() {
  return (
    <>
      <h4 className={s.dealHead}>Analytics</h4>
      <div className={s.dealNumbers}>
        {([['Tickets finished', 24, ''], ['Hours tracked', 186, ''], ['On time', 96, '%']] as const).map(([label, to, unit], i) => (
          <div key={label} className={`${s.dealCard} ${s.dealRise}`} style={{ ...at(0.3 + i * 0.2), borderColor: C.line }}>
            <span style={{ color: C.inkSoft }}>{label}</span>
            <b className={s.dealNumber}><Count to={to} d={0.5 + i * 0.2} />{unit}</b>
          </div>
        ))}
      </div>
      <b>Work finished by week</b>
      <div className={s.dealBars} style={{ borderColor: C.line }}>
        {BARS.map((h, i) => <span key={i} style={{ ...at(1 + i * 0.15), height: `${h}%`, backgroundColor: i === BARS.length - 1 ? C.brand : C.bar }} />)}
      </div>
    </>
  );
}
