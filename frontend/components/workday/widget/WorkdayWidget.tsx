'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Coffee, LogOut, Maximize2, Minus, Phone, PictureInPicture2, Play, SquareArrowDownLeft, UsersRound, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useIsPhone, pagePoint, pageRect, pageViewport } from '@apex/shared-utilities';
import { useAuthStore } from '@apex/core-identity';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { PunchModal } from '@/components/attendance/PunchModal';
import { useAttendanceV2 } from '@/components/attendance/useAttendanceV2';
import { getMyAttendanceTodayV2 } from '@/components/attendance-v2/my-attendance-v2-api';
import { formatTime } from '@/components/attendance-v2/status-presentation';
import { BreakModal } from '../BreakModal';
import { EndDayModal } from '../EndDayModal';
import { MeetingChooser } from '../MeetingChooser';
import { useStartCall } from '../start-call';
import { showMeetingOverlay } from '../meeting-overlay-store';
import { readWorkdayView } from '../workday-offer';
import { readWorkStatus } from '../work-status';
import { requestWorkdayAction } from '../workday-action-request';
import device from '../workday-device.module.css';
import { workdayStripFontClass } from '../workday-strip-font';
import type { DesktopBridge } from './desktop-bridge';
import { canPopOut, usePopOut } from './pop-out';
import { SmokeTimer } from './SmokeTimer';
import { SMOKE_STYLE } from './smoke-renderer';
import { useWorkdayClock } from './useWorkdayClock';
import { SMOKE_WIDTH, WIDGET_WIDTH, useWidgetAppearance, useWidgetLayout, type WidgetLayout } from './widget-preferences';
import { attendanceLook, formatBreak, formatClock, formatShort, openPause, widgetFace } from './workday-time';
import styles from './workday-widget.module.css';

const EDGE = 8;
const noChange = () => () => {};

/**
 * The floating workday widget: the full card, or only the running time as
 * smoke. Both show the same clock and the same workday record, and every action
 * opens the dialog the Home workday bar uses. Computers only; phones have
 * their own workday prompt.
 */
export function WorkdayWidget() {
  const isPhone = useIsPhone();
  const userId = useAuthStore((state) => state.user?.id);
  if (!userId || isPhone) return null;
  return <Widget key={userId} userId={userId} />;
}

function Widget({ userId }: { userId: string }) {
  const [layout, setLayout] = useWidgetLayout(userId);
  const [appearance] = useWidgetAppearance(userId);
  const { popped, open, close: closeWindow } = usePopOut();
  const supported = useSyncExternalStore(noChange, canPopOut, () => false);
  if (layout.view === 'closed') return null;

  const close = () => {
    closeWindow();
    setLayout({ view: 'closed' });
    toast('Workday widget closed. Turn it back on in Settings, Display & theme.');
  };
  const pop: PopOut = { popped, open: supported ? open : null, back: closeWindow };
  const view = layout.view === 'minimized'
    ? <Minimized layout={layout} setLayout={setLayout} appearance={appearance} onClose={close} pop={pop} />
    : <Expanded layout={layout} setLayout={setLayout} onClose={close} pop={pop} />;
  // Popped out, the same widget fills its own floating window instead of sitting in the page.
  return popped ? createPortal(<div className={styles.popped}>{view}</div>, popped.document.body) : view;
}

/**
 * The desktop app's see-through window: the widget is all there is in it, and
 * closing it hides it to the tray. Signed out, the app's sign-in window opens.
 */
export function DesktopWorkdayWidget({ bridge }: { bridge: DesktopBridge }) {
  const userId = useAuthStore((state) => state.user?.id);
  if (!userId) return null;
  return <DesktopWidget key={userId} userId={userId} bridge={bridge} />;
}

function DesktopWidget({ userId, bridge }: { userId: string; bridge: DesktopBridge }) {
  const [saved, setLayout] = useWidgetLayout(userId);
  const [appearance] = useWidgetAppearance(userId);
  // "Closed" belongs to the widget inside Apex OS pages; the desktop app has its own hide.
  const layout = saved.view === 'closed' ? { ...saved, view: 'expanded' as const } : saved;
  // Called with no arguments: the app's bridge accepts only plain values, never a click event.
  const hide = () => bridge.hide();
  const pop: PopOut = { popped: window, open: null, back: hide, desktop: bridge };
  return (
    <div className={styles.popped} data-host="desktop">
      {layout.view === 'minimized'
        ? <Minimized layout={layout} setLayout={setLayout} appearance={appearance} onClose={hide} pop={pop} />
        : <Expanded layout={layout} setLayout={setLayout} onClose={hide} pop={pop} />}
    </div>
  );
}

/**
 * Where the widget is shown outside the page. `popped` is the window it is in
 * (the browser's floating window, or the desktop app's), `open` is null where
 * the browser has no floating window, and `desktop` is set inside the desktop app.
 */
type PopOut = { popped: Window | null; open: ((width: number, height: number) => Promise<void>) | null; back: () => void; desktop?: DesktopBridge };
type ViewProps = { layout: WidgetLayout; setLayout: (change: Partial<WidgetLayout>) => void; onClose: () => void; pop: PopOut };

/** Pop out to a floating window, or come back into the page. */
function PopOutButton({ pop, box, className }: { pop: PopOut; box: React.RefObject<HTMLElement | null>; className?: string }) {
  if (pop.desktop) return null;
  if (pop.popped) {
    return <button type="button" className={className} aria-label="Put the widget back in the page" title="Back to the page" onClick={pop.back}><SquareArrowDownLeft /></button>;
  }
  if (!pop.open) return null;
  const open = pop.open;
  return (
    <button type="button" className={className} aria-label="Pop out: keep the widget on top of other windows" title="Pop out over other windows"
      onClick={() => { if (!box.current) return; const rect = pageRect(box.current); void open(rect.width, rect.height); }}>
      <PictureInPicture2 />
    </button>
  );
}

/**
 * Outside the page, the window is sized to the view the person switched to. A
 * height of 0 means "as tall as the widget turned out".
 */
function useFitWindow(pop: PopOut, box: React.RefObject<HTMLElement | null>, width: number, height: number) {
  const { popped, desktop } = pop;
  useEffect(() => {
    const element = box.current;
    if (!popped || !element) return;
    const fit = () => {
      const tall = height || element.getBoundingClientRect().height;
      if (desktop) desktop.fit(width, tall);
      else {
        try { popped.resizeBy(Math.round(width - popped.innerWidth), Math.round(tall - popped.innerHeight)); } catch { /* the browser decides */ }
      }
    };
    fit();
    if (height || !desktop) return;
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [popped, desktop, box, width, height]);
}

/** Today's attendance, asked again whenever the workday changes state. */
function useToday(popped: Window | null) {
  const clock = useWorkdayClock(true, popped);
  const { data: day, refetch } = useQuery({
    queryKey: ['my-attendance-v2', 'today'],
    queryFn: getMyAttendanceTodayV2,
    staleTime: 60_000,
    retry: false,
  });
  const state = `${clock.today?.session?.id}:${clock.today?.session?.status}`;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!clock.today) return;
    if (seen.current !== null && seen.current !== state) void refetch();
    seen.current = state;
  }, [clock.today, refetch, state]);
  return { ...clock, day, face: widgetFace(clock.today, day) };
}

/**
 * Dragging by a surface that may also be clicked. The drag moves the element
 * itself and saves once at the end, kept inside the window; `endedDrag` tells a
 * click that followed a drag apart from a real one.
 */
function useDrag(layout: WidgetLayout, setLayout: ViewProps['setLayout']) {
  const box = useRef<HTMLElement>(null);
  const from = useRef<{ x: number; y: number; rect: DOMRect } | null>(null);
  const dragged = useRef(false);

  const place = (event: PointerEvent) => {
    const start = from.current!;
    const { rect } = start;
    const clamp = (value: number, room: number) => Math.round(Math.min(Math.max(value, EDGE), Math.max(EDGE, room - EDGE)));
    const viewport = pageViewport();
    const at = pagePoint(event);
    return {
      right: clamp(viewport.width - rect.right - (at.x - start.x), viewport.width - rect.width),
      bottom: clamp(viewport.height - rect.bottom - (at.y - start.y), viewport.height - rect.height),
    };
  };
  const handlers = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      dragged.current = false;
      const blocked = (event.target as HTMLElement).closest('[data-no-drag]');
      if (event.button !== 0 || blocked || !box.current) return;
      from.current = { ...pagePoint(event), rect: pageRect(box.current) };
      event.currentTarget.setPointerCapture(event.pointerId); // a quick flick leaves the widget at once
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = from.current;
      if (!start || !box.current) return;
      if (!dragged.current) {
        const at = pagePoint(event);
        if (Math.hypot(at.x - start.x, at.y - start.y) < 5) return;
        dragged.current = true;
      }
      const next = place(event);
      box.current.style.setProperty('--right', `${next.right}px`);
      box.current.style.setProperty('--bottom', `${next.bottom}px`);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (from.current && dragged.current) setLayout(place(event));
      from.current = null;
    },
    onPointerCancel() { from.current = null; },
  };
  const position = { '--right': `${layout.right}px`, '--bottom': `${layout.bottom}px` } as React.CSSProperties;
  /** True once for the click that ends a drag. */
  const endedDrag = () => { const was = dragged.current; dragged.current = false; return was; };
  return { box, endedDrag, handlers, position };
}

/** The corner grip. It sits at the top left because the widget is anchored to the bottom right. */
function ResizeGrip({ value, range, onChange }: { value: number; range: { min: number; max: number }; onChange: (width: number) => void }) {
  const from = useRef<{ x: number; value: number } | null>(null);
  const set = (next: number) => onChange(Math.round(Math.min(range.max, Math.max(range.min, next))));
  return (
    <div
      role="slider" tabIndex={0} aria-label="Widget size" aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={value}
      className={styles.grip} data-no-drag
      onPointerDown={(e) => { from.current = { x: e.clientX, value }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (from.current) set(from.current.value + from.current.x - e.clientX); }}
      onPointerUp={() => { from.current = null; }}
      onPointerCancel={() => { from.current = null; }}
      onKeyDown={(e: KeyboardEvent) => {
        const step = { ArrowUp: 20, ArrowRight: 20, ArrowDown: -20, ArrowLeft: -20 }[e.key];
        if (step) { e.preventDefault(); set(value + step); }
      }}
    />
  );
}

function Minimized({ layout, setLayout, onClose, appearance, pop }: ViewProps & { appearance: ReturnType<typeof useWidgetAppearance>[0] }) {
  const { face, seconds } = useToday(pop.popped);
  const { box, endedDrag, handlers, position } = useDrag(layout, setLayout);
  const text = face.kind === 'timer' ? formatClock(seconds) : face.text;
  const { aspect, digitWidth } = SMOKE_STYLE[appearance];
  const spill = layout.smoke / digitWidth;
  const size = {
    ...position,
    '--w': `${layout.smoke}px`,
    '--pad-x': `${Math.max(EDGE, (spill - layout.smoke) / 2)}px`,
    '--pad-y': `${Math.max(EDGE, (spill / aspect - layout.smoke * 0.26) / 2)}px`,
  } as React.CSSProperties;
  useFitWindow(pop, box, spill, Math.max(spill / aspect, layout.smoke * 0.26));
  return (
    <section ref={box} aria-label="Workday timer" className={styles.minimized} style={size}>
      {face.kind === 'timer' ? (
        // The smoke may spill past the time itself; only the time takes clicks.
        <div className={styles.spill} style={{ width: pop.popped && !pop.desktop ? `min(100vw, ${aspect * 100}vh)` : spill }}>
          <SmokeTimer text={text} appearance={appearance} />
        </div>
      ) : (
        // No time running: a small glass pill with the day's status (owner, 15 Dec 2026).
        <span aria-hidden="true" className={`${device.device} ${styles.plainStatus}`} data-tone={face.text === 'Not started' ? 'working' : 'idle'}>
          <span className={device.screen}>
            <span className={device.pulse} data-still="true" />{text}
          </span>
        </span>
      )}
      <button type="button" className={styles.restore} aria-label={`${text}. Open the workday widget`} {...(pop.popped ? {} : handlers)}
        onClick={() => { if (!endedDrag()) setLayout({ view: 'expanded' }); }} />
      <button type="button" className={styles.hoverClose} aria-label="Close workday timer" onClick={onClose}><X size={12} /></button>
      {pop.desktop
        ? <button type="button" className={styles.hoverPop} aria-label="Open the workday widget" onClick={() => setLayout({ view: 'expanded' })}><Maximize2 /></button>
        : <PopOutButton pop={pop} box={box} className={styles.hoverPop} />}
      {!pop.popped && <ResizeGrip value={layout.smoke} range={SMOKE_WIDTH} onChange={(smoke) => setLayout({ smoke })} />}
    </section>
  );
}

function Expanded({ layout, setLayout, onClose, pop }: ViewProps) {
  const client = useQueryClient();
  const { today, day, face, seconds, breaks } = useToday(pop.popped);
  const { box, handlers, position } = useDrag(layout, setLayout);
  const { punchEnabled, isLoading: punchStatusLoading } = useAttendanceV2();
  const [dialog, setDialog] = useState<'break' | 'meeting' | 'endDay' | 'punchOut' | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  const { session, startWorkAt, isStaleSession } = readWorkdayView(today);
  const status = readWorkStatus(today);
  const working = status.kind === 'working' && !isStaleSession;
  const look = startWorkAt ? attendanceLook(day) : null;
  const { startCall, starting: startingCall } = useStartCall(() => { void client.invalidateQueries({ queryKey: ['my-attendance-today'] }); });

  const done = () => {
    setDialog(null);
    void client.invalidateQueries({ queryKey: ['workday-today'] });
    void client.invalidateQueries({ queryKey: ['my-attendance-today'] });
  };
  // Same choice as the Home workday bar: a punch out where punching is on, and
  // the plain End Day dialog otherwise and for a day left open earlier.
  // Popped out, a dialog opens in the Apex tab, which is brought forward where the browser allows it.
  const show = (next: NonNullable<typeof dialog>) => { setDialog(next); if (pop.popped) window.focus(); };
  const endDay = () => {
    if (isStaleSession) show('endDay');
    else if (punchStatusLoading) toast('Checking attendance settings…');
    else show(punchEnabled ? 'punchOut' : 'endDay');
  };

  // In the desktop app a dialog needs room, so the window grows while one is open.
  useFitWindow(pop, box, pop.desktop && dialog ? 560 : layout.width, pop.desktop ? (dialog ? 760 : 0) : layout.width * 1.09);
  const dialogs = (
    <>
      {dialog === 'break' && <BreakModal onClose={() => setDialog(null)} onBreakStarted={done} />}
      {dialog === 'meeting' && <MeetingChooser onClose={() => setDialog(null)} onStarted={done} />}
      {dialog === 'endDay' && <EndDayModal session={session} elapsedWorkMinutes={Math.floor(seconds / 60)} totalBreakMinutes={breaks} onClose={() => setDialog(null)} onEnded={done} />}
      {/* A punch finished on a phone closes without onPunched, so closing refreshes too. */}
      {dialog === 'punchOut' && <PunchModal type="PUNCH_OUT" onClose={done} onPunched={done} />}
    </>
  );

  // What the card shows (owner, 17 Dec 2026, canvas page 36 boards 9–11: T2 with the bold app font).
  const pause = openPause(today, Date.now());
  const workedMinutes = Math.floor(seconds / 60);
  const lateNote = look && look.label !== 'Present' ? ` · ${look.label}` : '';
  const breakNote = `${formatBreak(breaks)} break`;
  const meetingOpen = () => { showMeetingOverlay(); if (pop.popped) window.focus(); };
  // Starting the day stays with Home's workday bar, the one place that starts a day:
  // the widget leaves it a request and opens Home, as the phone prompt does.
  const startDay = () => {
    requestWorkdayAction('start');
    if (pathname !== '/dashboard') router.push('/dashboard');
    if (pop.popped) window.focus();
  };
  let screen: { tone: 'working' | 'break' | 'meeting' | 'call' | 'idle'; label: string; labelTime?: string; body?: ReactNode; sub?: string };
  if (face.kind === 'timer' && pause) {
    screen = {
      tone: pause.kind,
      label: PAUSE_LABEL[pause.kind],
      labelTime: formatShort(pause.minutes),
      body: <Strip text={PAUSE_WORD[pause.kind]} word />,
      sub: `Work held at ${formatShort(workedMinutes)}`,
    };
  } else if (face.kind === 'timer') {
    const ended = !working && !isStaleSession && session?.logoutAt;
    screen = {
      tone: working || isStaleSession ? 'working' : 'idle',
      label: status.label ?? 'Working',
      body: <Strip text={formatClock(seconds)} timer />,
      sub: ended ? `${formatTime(startWorkAt)} – ${formatTime(session.logoutAt)} · ${breakNote}` : `Since ${formatTime(startWorkAt)} · ${breakNote}${lateNote}`,
    };
  } else if (face.text === 'Not started') {
    // No time strip before the day starts: only Start your day, as the main key below.
    screen = { tone: 'working', label: status.label ?? 'Not started' };
  } else {
    screen = { tone: 'idle', label: DAY_OFF_LABEL[face.text] ?? face.text, body: <Strip text={face.text === 'Loading…' ? '--:--:--' : face.text.toUpperCase()} word={face.text !== 'Loading…'} dim={face.text === 'Loading…'} /> };
  }
  const notStarted = face.kind !== 'timer' && face.text === 'Not started';
  const primary: { icon: ReactNode; label: string; disabled: boolean; onClick: () => void; note?: string } = notStarted
    // The desktop app's window has no Home to start from.
    ? pop.desktop
      ? { icon: <Play fill="currentColor" />, label: 'Start your day in Apex OS', disabled: true, onClick: () => {}, note: 'Start your day in Apex OS' }
      : { icon: <Play fill="currentColor" />, label: 'Start your day', disabled: false, onClick: startDay }
    : pause?.kind === 'meeting'
    ? { icon: <UsersRound />, label: 'Open meeting', disabled: false, onClick: meetingOpen }
    : pause
      // The pause screen in the Apex tab holds Resume work; this brings it forward.
      ? { icon: <Play fill="currentColor" />, label: 'Resume work', disabled: false, onClick: () => window.focus(), note: 'Resume from the pause screen in Apex OS' }
      : { icon: <Coffee />, label: 'Take a break', disabled: !working, onClick: () => show('break') };

  return (
    <section ref={box} aria-label="Workday widget" className={`${styles.card} ${device.device} ${workdayStripFontClass}`} data-tone={screen.tone} style={{ ...position, '--w': pop.popped && !pop.desktop ? 'min(100vw, 90vh)' : `${layout.width}px` } as React.CSSProperties}>
      {!pop.popped && <ResizeGrip value={layout.width} range={WIDGET_WIDTH} onChange={(width) => setLayout({ width })} />}
      <div className={device.screen}>
        <header className={styles.header} {...(pop.popped ? {} : handlers)}>
          <span className={styles.logos}>
            <span className={styles.apex} role="img" aria-label="Apex">A</span>
            <Image src="/brand/technoedge-logo.png" alt="TechnoEdge" width={56} height={56} draggable={false} />
          </span>
          <span className={styles.controls} data-no-drag>
            {/* The bell's panel needs the page; the floating window is too small for it. */}
            {!pop.popped && <span className={styles.bell} data-up={layout.bottom < 420} data-open-right={layout.right > 420}><NotificationBell /></span>}
            <PopOutButton pop={pop} box={box} />
            <button type="button" aria-label="Minimize to smoke timer" onClick={() => setLayout({ view: 'minimized' })}><Minus /></button>
            <button type="button" aria-label="Close workday widget" onClick={onClose}><X /></button>
          </span>
        </header>
        <p className={device.label}>
          <span className={device.pulse} data-still={face.kind !== 'timer' || screen.tone === 'idle' || undefined} aria-hidden="true" />
          {screen.label}
          {screen.labelTime && <span className={device.labelTime}><span className="sr-only">for </span>{screen.labelTime}</span>}
        </p>
        {screen.body && <div className={device.strip}>{screen.body}{screen.sub && <p className={device.sub}>{screen.sub}</p>}</div>}
      </div>

      <div className={device.keys}>
        <button type="button" className={device.primaryKey} aria-disabled={primary.disabled || undefined} title={primary.note}
          onClick={primary.disabled ? undefined : primary.onClick}>
          {primary.icon}<span>{primary.label}</span>
        </button>
        <div className={device.keyRow}>
          <Action icon={<UsersRound />} label="Meeting" tone="meeting" disabled={!working && status.kind !== 'meeting'}
            onClick={() => (status.kind === 'meeting' ? meetingOpen() : show('meeting'))} />
          <Action icon={<Phone />} label="Call" tone="call" disabled={!working || startingCall} onClick={() => void startCall()} />
          <Action icon={<LogOut />} label="End Day" disabled={!working && !isStaleSession} onClick={endDay} />
        </div>
      </div>

      {pop.popped ? createPortal(dialogs, document.body) : dialogs}
    </section>
  );
}

const PAUSE_LABEL = { break: 'On a break', meeting: 'In a meeting', call: 'On a call' } as const;
const PAUSE_WORD = { break: 'BREAK', meeting: 'MEETING', call: 'CALL' } as const;
const DAY_OFF_LABEL: Record<string, string> = { Leave: 'On leave', Holiday: 'Holiday', 'Weekly Off': 'Weekly off', Absent: 'Absent', 'Loading…': 'Loading' };

/** The strip's big text: the running time, or one word (BREAK, LEAVE, …). Long words get smaller. */
function Strip({ text, timer, word, dim }: { text: string; timer?: boolean; word?: boolean; dim?: boolean }) {
  return timer
    ? <span role="timer" aria-label="Time worked today" className={device.time}>{text}</span>
    : <span className={device.time} data-word={word || undefined} data-long={text.length > 8 || undefined} data-dim={dim || undefined}>{text}</span>;
}

/** A disabled action stays focusable so its reason can be read. */
function Action({ icon, label, tone, disabled, note, onClick }: { icon: ReactNode; label: string; tone?: 'meeting' | 'call'; disabled?: boolean; note?: string; onClick?: () => void }) {
  return (
    <button type="button" className={device.key} data-tone={tone} aria-disabled={disabled || undefined} title={note} onClick={disabled ? undefined : onClick}>
      {icon}<span>{label}</span>{note && <span className="sr-only">. {note}</span>}
    </button>
  );
}
