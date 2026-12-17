'use client';

import { use, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, MapPin, ShieldAlert } from 'lucide-react';
import { AttendanceCamera } from '@/components/attendance/AttendanceCamera';
import { useLocationAcquisition } from '@/components/attendance/useLocationAcquisition';
import {
  forgetHandoffSecret,
  takeHandoffToken,
  viewHandoff,
  type HandoffView,
} from '@/components/attendance/handoff-api';
import { newIdempotencyKey, submitPunch } from '@/components/attendance/punch-api';
import { RemediationDialog, useRemediation } from '@apex/shared-remediation';
import { currentDeviceEvidence } from '@/components/attendance/device-evidence';

/**
 * The phone half of the punch handoff.
 *
 * Deliberately OUTSIDE the (dashboard) route group: no sidebar, no topbar, no
 * navigation to anywhere else. Someone finishing a punch on their phone in a
 * doorway should see one task and no way to wander into the rest of Apex OS.
 *
 * THE FRAGMENT PROBLEM. The secret arrives in `#token=...` because a fragment
 * is never sent to a server and so cannot be logged. But a login redirect is a
 * navigation, and navigations lose fragments. So the token is read and stashed
 * BEFORE anything can redirect, the redirect carries only the handoff id, and
 * the secret is recovered from session storage on the way back.
 *
 * The stash is cleared on every ending — completion, refusal, expiry — so a
 * shared phone does not keep a live punch secret.
 */

type Phase = 'checking' | 'invalid' | 'location' | 'photo' | 'submitting' | 'done';

/**
 * `params` is a PROMISE on Next 15 and later; this project runs Next 16 with
 * React 19, which exports `use`. A client page unwraps it with `use(params)`.
 *
 * History, so this does not swing back again: on Next 14 with React 18.3.1
 * `params` was a plain object and `use` did not exist at runtime, and reading
 * it with `use()` crashed the page. After the move to Next 16 the page kept
 * reading `params.handoffId` directly; that is `undefined` on a promise, so
 * every link called `/punch-handoff/undefined/view`, got 404 and showed
 * "This punch link is not valid". verify-punch-capture-paths.mjs now checks
 * the React the frontend actually runs and enforces whichever shape fits it.
 */
export default function MobilePunchPage({
  params,
}: {
  params: Promise<{ handoffId: string }>;
}) {
  const { handoffId } = use(params);
  const loc = useLocationAcquisition();

  const [phase, setPhase] = useState<Phase>('checking');
  const [handoff, setHandoff] = useState<HandoffView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remediation = useRemediation();
  const { openFrom } = remediation;
  const [token, setToken] = useState<string | null>(null);

  // A live clock, so the page shows what is about to be recorded rather than
  // whatever the moment the page happened to load. Ticks only while the punch
  // is still being prepared.
  //
  // It starts EMPTY and is filled in only on the phone, after mount. The page
  // is also rendered on the server, which runs in UTC; a clock rendered there
  // differs from the phone's local time, and React then reports a hydration
  // mismatch (#418) on every open. An empty first render matches on both.
  const [now, setNow] = useState<Date | null>(null);
  const settled = phase === 'done' || phase === 'invalid';
  useEffect(() => {
    setNow(new Date());
  }, []);
  useEffect(() => {
    if (settled) return;
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [settled]);

  const dateLabel = now
    ? now.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';
  const clock = now ? now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—';

  // Runs before any redirect can discard the fragment. takeHandoffToken reads
  // the hash, stashes the secret, strips the address bar, and falls back to the
  // stash when arriving back from login -- all in one place, so no ordering
  // mistake here can lose the token.
  //
  // `null` means "not looked yet"; `''` means "looked, found nothing". Without
  // that distinction the auth effect below cannot tell a page that is still
  // reading the fragment from one that has no token at all.
  useEffect(() => {
    setToken(takeHandoffToken(handoffId) ?? '');
  }, [handoffId]);

  useEffect(() => {
    if (token === null) return;

    // Looked, and there was nothing. A bare URL with no fragment and no stash
    // cannot complete a punch, and must say so rather than sit on a spinner.
    if (token === '') {
      setPhase('invalid');
      setError('This punch link is incomplete. Scan the QR code again from your computer.');
      return;
    }

    // NO LOGIN. The token is the credential: it is single-use, expires in
    // minutes, is stored only as a hash, and names the employee and the punch
    // type on the server side where the phone cannot influence them. Sending an
    // employee through a login screen to finish a punch their own laptop
    // already authorised is friction with no security to show for it.
    //
    // The server still refuses a session belonging to a DIFFERENT employee, so
    // a colleague scanning this QR on their own signed-in phone is turned away.
    (async () => {
      try {
        const view = await viewHandoff(handoffId, token);
        setHandoff(view);
        setPhase('location');
        void loc.locate();
      } catch (err: any) {
        forgetHandoffSecret(handoffId);
        setPhase('invalid');
        setError(err?.response?.data?.message ?? 'This punch link is not valid.');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, handoffId]);

  useEffect(() => {
    if (phase === 'location' && loc.phase === 'ready') setPhase('photo');
  }, [phase, loc.phase]);

  const onCaptured = useCallback(
    async (photoAssetId: string) => {
      if (!handoff || !loc.sample) return;
      setPhase('submitting');
      try {
        await submitPunch({
          type: handoff.intent,
          latitude: loc.sample.latitude,
          longitude: loc.sample.longitude,
          accuracyMeters: loc.sample.accuracyMeters,
          altitudeMeters: loc.sample.altitudeMeters,
          photoAssetId,
          clientCapturedAt: loc.sample.capturedAt,
          // The server reads the shared key from the handoff it claims; this is
          // only a fallback for the non-handoff path.
          idempotencyKey: newIdempotencyKey(),
          handoffId,
          handoffToken: token ?? undefined,
          device: currentDeviceEvidence(),
        });
        forgetHandoffSecret(handoffId);
        setPhase('done');
      } catch (err: any) {
        forgetHandoffSecret(handoffId);
        setPhase('invalid');
        if (openFrom(err)) {
          setError(err.remediation.title || 'The punch could not be recorded.');
          return;
        }
        setError(err?.response?.data?.message ?? 'The punch could not be recorded.');
      }
    },
    [handoff, loc.sample, handoffId, openFrom, token],
  );

  const title = handoff?.intent === 'PUNCH_OUT' ? 'Punch out' : 'Punch in';
  // Short date for the label over the camera, so it fits the narrowest phones.
  const shortDate = now ? now.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—';
  const accuracy = loc.sample?.accuracyMeters != null ? `${Math.round(loc.sample.accuracyMeters)} m` : '—';
  // Height that follows the phone's real visible screen (not the one behind the
  // browser's address bar), with room kept for a notch and the home bar.
  const fullScreen = { minHeight: '100dvh' } as const;
  const safeArea = {
    paddingTop: 'max(20px, env(safe-area-inset-top))',
    paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
    paddingLeft: 'max(20px, env(safe-area-inset-left))',
    paddingRight: 'max(20px, env(safe-area-inset-right))',
  } as const;

  return (
    <main className="apex-green-section mx-auto flex w-full max-w-md flex-col justify-center gap-4" style={{ ...fullScreen, ...safeArea }}>
      {phase !== 'photo' && (
        <header className="apex-card">
          <p className="apex-text-subtle text-xs font-semibold uppercase tracking-widest">
            Apex OS Attendance
          </p>
          <h1 className="apex-text mt-0.5 text-xl font-semibold">{title}</h1>
          {handoff?.employeeName && (
            <p className="apex-text mt-1 text-sm font-medium">{handoff.employeeName}</p>
          )}
          <div className="apex-text-muted mt-2 flex items-center gap-1.5 text-xs">
            <Clock size={13} className="apex-text-subtle" />
            <span>{dateLabel}</span>
            <span aria-hidden="true">·</span>
            {/* Live, so the employee can see the system agrees with their watch
                before they commit. The authoritative punch time is the server's. */}
            <span className="tabular-nums">{clock}</span>
          </div>
        </header>
      )}

      {phase === 'checking' && <Waiting label="Checking this link…" />}

      {phase === 'invalid' && (
        <div className="apex-card text-center">
          <ShieldAlert size={20} className="mx-auto mb-2 text-amber-500" />
          <p className="apex-text text-sm font-medium">{error}</p>
          <p className="apex-text-muted mt-1 text-xs">
            Start the punch again from your computer, or ask your manager or HR to record it.
          </p>
        </div>
      )}

      {phase === 'location' && (
        <div className="apex-card text-center">
          {loc.phase === 'failed' ? (
            <>
              {/* Already on the phone: the shared message's closing "or use your phone" is dropped, as on the punch screen. */}
              <p className="text-sm font-medium text-red-700 dark:text-red-400">
                {(loc.message ?? '').replace(/,?\s*or use your phone\.?\s*$/i, '.')}
              </p>
              {!loc.terminal && (
                <button
                  onClick={() => void loc.locate()}
                  className="apex-btn-primary mt-3 min-h-[48px] w-full rounded-xl px-4 text-base font-semibold"
                >
                  Try again
                </button>
              )}
            </>
          ) : (
            <>
              <MapPin size={18} className="apex-text-subtle mx-auto mb-2" />
              <p className="apex-text-muted text-sm">Getting your location…</p>
            </>
          )}
        </div>
      )}

      {phase === 'photo' && (
        // The camera is the whole screen, like a mirror. What is about to be
        // recorded (who, the time, how exact the location is) sits on top.
        <div className="fixed inset-0 z-10 overflow-hidden overscroll-none bg-black" style={{ height: '100dvh', touchAction: 'none' }}>
          <h1 className="sr-only">{title}</h1>
          <AttendanceCamera
            layout="frame"
            onCaptured={onCaptured}
            handoff={token ? { handoffId, handoffToken: token } : null}
            topBar={
              <>
                <div className="min-w-0 rounded-2xl bg-black/45 px-3 py-2 text-white">
                  <p className="text-base font-semibold leading-tight">{title}</p>
                  {handoff?.employeeName && (
                    <p className="line-clamp-2 break-words text-sm leading-tight text-white/85">{handoff.employeeName}</p>
                  )}
                </div>
                <dl className="shrink-0 rounded-2xl bg-black/45 px-3 py-2 text-right text-white">
                  <dt className="sr-only">Time</dt>
                  <dd className="text-base font-semibold leading-tight tabular-nums">{clock}</dd>
                  <dt className="sr-only">Date and location accuracy</dt>
                  <dd className="text-sm leading-tight text-white/85 tabular-nums">{shortDate} · {accuracy}</dd>
                </dl>
              </>
            }
          />
        </div>
      )}

      {phase === 'submitting' && <Waiting label="Recording your punch…" />}

      {phase === 'done' && (
        <div className="apex-card text-center">
          <CheckCircle2 size={22} className="mx-auto mb-2 text-emerald-500" />
          <p className="apex-text text-sm font-medium">Punch recorded</p>
          <p className="apex-text-muted mt-1 text-xs">
            You can close this page. Your computer has been updated.
          </p>
        </div>
      )}
      <RemediationDialog {...remediation.dialogProps} />
    </main>
  );
}

function Waiting({ label }: { label: string }) {
  return (
    <div className="apex-card flex items-center justify-center gap-2 py-8">
      <Loader2 size={16} className="apex-text-subtle animate-spin" />
      <span className="apex-text-muted text-sm">{label}</span>
    </div>
  );
}
