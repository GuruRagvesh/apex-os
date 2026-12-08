'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Coffee, LogIn, LogOut, Maximize2, Minus, Phone, PictureInPicture2, Play, SquareArrowDownLeft, UsersRound, X } from 'lucide-react';
import { useIsPhone } from '@apex/shared-utilities';
import { useAuthStore } from '@apex/core-identity';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { PunchModal } from '@/components/attendance/PunchModal';
import { useAttendanceV2 } from '@/components/attendance/useAttendanceV2';
import { getMyAttendanceTodayV2 } from '@/components/attendance-v2/my-attendance-v2-api';
import { formatTime } from '@/components/attendance-v2/status-presentation';
import { BreakModal } from '../BreakModal';
import { EndDayModal } from '../EndDayModal';
import { MeetingChooser } from '../MeetingChooser';
import { showMeetingOverlay } from '../meeting-overlay-store';
import { readWorkdayView, workdayOffer } from '../workday-offer';
import { readWorkStatus } from '../work-status';
import { workdayApi } from '@/lib/api';
import type { DesktopBridge } from './desktop-bridge';
import { canPopOut, usePopOut } from './pop-out';
import { SmokeTimer } from './SmokeTimer';
import { SMOKE_STYLE } from './smoke-renderer';
import { useWorkdayClock } from './useWorkdayClock';
import { SMOKE_WIDTH, WIDGET_WIDTH, useWidgetAppearance, useWidgetLayout, type WidgetLayout } from './widget-preferences';
import { attendanceLook, formatBreak, formatClock, widgetFace } from './workday-time';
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
      onClick={() => { const rect = box.current?.getBoundingClientRect(); if (rect) void open(rect.width, rect.height); }}>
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
function useDrag(layout: WidgetLayout, setLayout: ViewProps['setLayout'], desktop?: DesktopBridge) {
  const box = useRef<HTMLElement>(null);
  const from = useRef<{ x: number; y: number; rect: DOMRect; screenX: number; screenY: number; windowX: number; windowY: number } | null>(null);
  const dragged = useRef(false);

  const place = (event: PointerEvent) => {
    const start = from.current!;
    const { rect } = start;
    const clamp = (value: number, room: number) => Math.round(Math.min(Math.max(value, EDGE), Math.max(EDGE, room - EDGE)));
    return {
      right: clamp(window.innerWidth - rect.right - (event.clientX - start.x), window.innerWidth - rect.width),
      bottom: clamp(window.innerHeight - rect.bottom - (event.clientY - start.y), window.innerHeight - rect.height),
    };
  };
  const handlers = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      dragged.current = false;
      const blocked = (event.target as HTMLElement).closest('[data-no-drag]');
      if (event.button !== 0 || blocked || !box.current) return;
      from.current = {
        x: event.clientX, y: event.clientY, rect: box.current.getBoundingClientRect(),
        screenX: event.screenX, screenY: event.screenY, windowX: window.screenX, windowY: window.screenY,
      };
      event.currentTarget.setPointerCapture(event.pointerId); // a quick flick leaves the widget at once
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = from.current;
      if (!start || !box.current) return;
      if (!dragged.current) {
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
        dragged.current = true;
      }
      // In the desktop app the whole window moves; the widget stays put inside it.
      if (desktop) { desktop.moveTo(start.windowX + event.screenX - start.screenX, start.windowY + event.screenY - start.screenY); return; }
      const next = place(event);
      box.current.style.setProperty('--right', `${next.right}px`);
      box.current.style.setProperty('--bottom', `${next.bottom}px`);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (from.current && dragged.current && !desktop) setLayout(place(event));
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
  const { box, endedDrag, handlers, position } = useDrag(layout, setLayout, pop.desktop);
  // The browser's floating window moves by its own title bar; the page and the desktop app move by dragging the widget.
  const drag = pop.popped && !pop.desktop ? {} : handlers;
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
      ) : <span aria-hidden="true" className={styles.plainStatus} style={{ color: face.color ?? undefined }}>{text}</span>}
      <button type="button" className={styles.restore} aria-label={`${text}. Open the workday widget`} {...drag}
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
  const { box, handlers, position } = useDrag(layout, setLayout, pop.desktop);
  const drag = pop.popped && !pop.desktop ? {} : handlers;
  const { punchEnabled, isLoading: punchStatusLoading } = useAttendanceV2();
  const [dialog, setDialog] = useState<'break' | 'meeting' | 'endDay' | 'punchIn' | 'punchOut' | null>(null);
  const [starting, setStarting] = useState(false);

  const { session, startWorkAt, isStaleSession } = readWorkdayView(today);
  const status = readWorkStatus(today);
  const working = status.kind === 'working' && !isStaleSession;
  const look = startWorkAt ? attendanceLook(day) : null;
  // Before the day starts the last button is Start Day; once it has started it is End Day.
  const canStart = workdayOffer(today) === 'start';

  const done = () => {
    setDialog(null);
    void client.invalidateQueries({ queryKey: ['workday-today'] });
    void client.invalidateQueries({ queryKey: ['my-attendance-today'] });
  };
  // Same choice as the Home workday bar: a punch out where punching is on, and
  // the plain End Day dialog otherwise and for a day left open earlier.
  // Popped out, a dialog opens in the Apex tab, which is brought forward where the browser allows it.
  const show = (next: NonNullable<typeof dialog>) => { setDialog(next); if (pop.popped) window.focus(); };
  // The same choice as WorkdayBar's Start Work: with punching on, starting the day is a
  // punch in (photo and location); otherwise the plain start. Never the legacy start while
  // the punch setting is still loading, or a day could start with no punch behind it.
  const startDay = async () => {
    if (punchStatusLoading) { toast('Checking attendance settings…'); return; }
    if (punchEnabled) { show('punchIn'); return; }
    setStarting(true);
    try {
      await workdayApi.startWork();
      toast.success('Workday started!');
    } catch (err) {
      toast.error((err as Error)?.message || 'Failed to start workday');
    } finally {
      setStarting(false);
      done();
    }
  };
  const endDay = () => {
    if (isStaleSession) show('endDay');
    else if (punchStatusLoading) toast('Checking attendance settings…');
    else show(punchEnabled ? 'punchOut' : 'endDay');
  };

  // In the desktop app a dialog needs room, so the window grows while one is open.
  useFitWindow(pop, box, pop.desktop && dialog ? 560 : layout.width, pop.desktop ? (dialog ? 760 : 0) : layout.width * 0.82);
  const dialogs = (
    <>
      {dialog === 'break' && <BreakModal onClose={() => setDialog(null)} onBreakStarted={done} />}
      {dialog === 'meeting' && <MeetingChooser onClose={() => setDialog(null)} onStarted={done} />}
      {dialog === 'endDay' && <EndDayModal session={session} elapsedWorkMinutes={Math.floor(seconds / 60)} totalBreakMinutes={breaks} onClose={() => setDialog(null)} onEnded={done} />}
      {/* A punch finished on a phone closes without onPunched, so closing refreshes too. */}
      {dialog === 'punchOut' && <PunchModal type="PUNCH_OUT" onClose={done} onPunched={done} />}
      {dialog === 'punchIn' && <PunchModal type="PUNCH_IN" onClose={done} onPunched={done} />}
    </>
  );

  return (
    <section ref={box} aria-label="Workday widget" className={styles.card} style={{ ...position, '--w': pop.popped && !pop.desktop ? 'min(100vw, 112vh)' : `${layout.width}px` } as React.CSSProperties}>
      {!pop.popped && <ResizeGrip value={layout.width} range={WIDGET_WIDTH} onChange={(width) => setLayout({ width })} />}
      <header className={styles.header} {...drag}>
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

      <div className={styles.face}>
        {face.kind === 'timer'
          ? <span role="timer" aria-label="Time worked today" className={styles.time}>{formatClock(seconds)}</span>
          : <span className={styles.status} style={{ color: face.color ?? undefined }}>{face.text}</span>}
      </div>

      <div className={styles.facts}>
        <span style={{ '--tone': look?.color ?? 'var(--text-secondary)' } as React.CSSProperties} title={look ? `Punch in · ${look.label}` : 'Punch in'}>
          <LogIn aria-hidden="true" /><span className="sr-only">Punched in{look ? `, ${look.label}` : ''}: </span>{formatTime(startWorkAt)}
        </span>
        <span style={{ '--tone': '#FF6A13' } as React.CSSProperties} title="Total break today">
          <Coffee aria-hidden="true" /><span className="sr-only">Total break: </span>{formatBreak(breaks)}
        </span>
      </div>

      <div className={styles.actions}>
        <Action icon={<Coffee />} label="Break" tone="#FF6A13" disabled={!working} onClick={() => show('break')} />
        <Action icon={<UsersRound />} label="Meeting" tone="#2563EB" disabled={!working && status.kind !== 'meeting'}
          onClick={() => (status.kind === 'meeting' ? showMeetingOverlay() : show('meeting'))} />
        <Action icon={<Phone />} label="Call" disabled note="Available in Phase 2" />
        {canStart
          ? <Action icon={<Play />} label={starting ? 'Starting…' : 'Start Day'} tone="#10B981" disabled={starting} onClick={() => void startDay()} />
          : <Action icon={<LogOut />} label="End Day" disabled={!working && !isStaleSession} onClick={endDay} />}
      </div>

      {pop.popped ? createPortal(dialogs, document.body) : dialogs}
    </section>
  );
}

/** A disabled action stays focusable so its reason can be read. */
function Action({ icon, label, tone, disabled, note, onClick }: { icon: ReactNode; label: string; tone?: string; disabled?: boolean; note?: string; onClick?: () => void }) {
  return (
    <button type="button" aria-disabled={disabled || undefined} title={note} onClick={disabled ? undefined : onClick}
      style={{ '--tone': tone ?? 'var(--text-secondary)' } as React.CSSProperties}>
      {icon}<span>{label}</span>{note && <span className="sr-only">. {note}</span>}
    </button>
  );
}
