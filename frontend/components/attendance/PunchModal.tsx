'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { QrCode, X } from 'lucide-react';
import { AttendanceCamera } from './AttendanceCamera';
import { useLocationAcquisition } from './useLocationAcquisition';
import { PunchHandoffQr } from './PunchHandoffQr';
import { newIdempotencyKey, submitPunch, type PunchResult, type PunchType } from './punch-api';
import { ModalPortal } from '../ui/ModalPortal';
import { RemediationDialog, useRemediation } from '@apex/shared-remediation';
import { currentDeviceEvidence } from './device-evidence';
import { useIsPhone } from '@apex/shared-utilities';

/**
 * The employee-facing punch flow (PE-4).
 *
 * Composes the three things a punch needs — a live photo, a fresh GPS reading,
 * and the workday mutation — into one deliberate action. The server does the
 * rest: it decides the business date, the geofence verdict and which work
 * session this punch belongs to.
 *
 * Two properties matter more than the visuals here:
 *
 *  1. One idempotency key per deliberate attempt. A network retry reuses it, so
 *     a dropped response can never become a second punch.
 *  2. A location the server flags for review is still a successful punch. This
 *     screen never tells anyone they were marked absent, on leave, or docked —
 *     it is not empowered to make that call, and saying so would be false.
 */

type Phase = 'location' | 'photo' | 'submitting' | 'done' | 'failed';

const TITLES: Record<PunchType, string> = {
  PUNCH_IN: 'Punch in',
  PUNCH_OUT: 'Punch out',
};

/**
 * The laptop layout (camera 3/4, QR 1/4) needs a wide, landscape screen. It is
 * chosen by the SHAPE of the screen, not by what the device says it is, so no
 * phone can end up with it, whatever its browser reports (Desktop site, a fine
 * pointer, an unusual screen size). Any of these gets the phone layout:
 * - held upright (taller than wide): every phone in portrait;
 * - narrower than 1024px: phones, small tablets, a narrow window;
 * - shorter than 500px: a phone held sideways.
 * A narrow laptop window gets it too, which is fine: the camera fills the
 * screen and the QR code is one tap away.
 */
const COMPACT_SCREEN_QUERY = '(orientation: portrait), (max-width: 1023.98px), (max-height: 500px)';
function subscribeCompactScreen(onChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(COMPACT_SCREEN_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
function useIsCompactScreen(): boolean {
  return useSyncExternalStore(
    subscribeCompactScreen,
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_SCREEN_QUERY).matches,
    () => false,
  );
}

/**
 * Some phones fail both checks above: "Desktop site" makes the window ~980px
 * wide, and some browsers (stylus phones, some Samsung/Xiaomi builds) report a
 * fine main pointer. The device's own screen does not change with either, so
 * any touch input plus a short screen side under 600px is a phone too.
 * Tablets and touch laptops are wider than that and keep the laptop layout.
 */
const PHONE_SCREEN_SIDE = 600;
function subscribePhoneScreen(onChange: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('resize', onChange);
  window.addEventListener('orientationchange', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
    window.removeEventListener('orientationchange', onChange);
  };
}
function isPhoneScreen(): boolean {
  if (typeof window === 'undefined' || !window.screen) return false;
  const touch =
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(any-pointer: coarse)').matches);
  const shortSide = Math.min(window.screen.width, window.screen.height);
  return touch && shortSide > 0 && shortSide < PHONE_SCREEN_SIDE;
}
function useIsPhoneScreen(): boolean {
  return useSyncExternalStore(subscribePhoneScreen, isPhoneScreen, () => false);
}

/** Verdicts that are recorded, reviewable, and explicitly not a penalty. */
const REVIEW_VERDICTS = ['OUTSIDE_GEOFENCE', 'LOW_ACCURACY', 'UNAVAILABLE'];

export function PunchModal({
  type,
  onClose,
  onPunched,
}: {
  type: PunchType;
  onClose: () => void;
  onPunched: (result: PunchResult) => void;
}) {
  const geo = useLocationAcquisition();
  // Phone and desktop share the same full-screen frame; they differ only in
  // how the QR handoff is offered.
  const isCompactScreen = useIsCompactScreen();
  const isPhoneByScreen = useIsPhoneScreen();
  const isPhone = useIsPhone() || isCompactScreen || isPhoneByScreen;
  const [phase, setPhase] = useState<Phase>('location');
  const [error, setError] = useState<string | null>(null);
  // A structured server decision opens the remediation dialog over this modal.
  const remediation = useRemediation();
  const { openFrom } = remediation;
  const [canRetry, setCanRetry] = useState(false);
  const [result, setResult] = useState<PunchResult | null>(null);

  // Both survive a retry: the key so the server recognises the retry as the
  // same attempt, the photo so a transient failure does not force the employee
  // to stand in front of the camera again.
  const idempotencyKeyRef = useRef<string>(newIdempotencyKey());
  const photoAssetIdRef = useRef<string | null>(null);
  const capturedAtRef = useRef<string | null>(null);

  useEffect(() => {
    void geo.locate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (geo.phase === 'ready') setPhase('photo');
  }, [geo.phase]);

  const send = useCallback(async () => {
    const reading = geo.sample;
    const photoAssetId = photoAssetIdRef.current;
    // Belt and braces: neither can be missing by this point, and neither has a
    // safe default worth inventing.
    if (!reading || !photoAssetId) {
      setPhase('failed');
      setError('The punch is missing its location or photo. Please start again.');
      setCanRetry(false);
      return;
    }

    setPhase('submitting');
    setError(null);

    try {
      const res = await submitPunch({
        type,
        idempotencyKey: idempotencyKeyRef.current,
        latitude: reading.latitude,
        longitude: reading.longitude,
        accuracyMeters: reading.accuracyMeters,
        altitudeMeters: reading.altitudeMeters,
        clientCapturedAt: capturedAtRef.current,
        photoAssetId,
        device: currentDeviceEvidence(),
      });
      setResult(res);
      setPhase('done');
      onPunched(res);
    } catch (err: any) {
      if (openFrom(err)) {
        // A remediation is a server decision, not a blip: no automatic resend.
        setPhase('failed');
        setCanRetry(false);
        setError(err.remediation.title || 'The punch was not accepted.');
        return;
      }
      // The shared authenticated client normalises rejected responses to the
      // response body. Support both that shape and a raw AxiosError so a real
      // 422 configuration decision is never misreported as a network outage.
      const statusCode = err?.statusCode ?? err?.status ?? err?.response?.status;
      const rawMessage = err?.message ?? err?.response?.data?.message;
      const message = typeof rawMessage === 'object' ? rawMessage?.message : rawMessage;

      // A transient failure keeps the same key and the same photo, so pressing
      // "Try again" resumes the attempt rather than starting a new one. A
      // rejection by the server (422/400/403) is a decision, not a blip, and
      // must not be hammered.
      const transient = !statusCode || statusCode >= 500 || statusCode === 408 || statusCode === 429;

      setPhase('failed');
      setCanRetry(transient);
      setError(
        typeof message === 'string'
          ? message
          : transient
            ? 'The punch could not be sent. Check your connection and try again.'
            : 'The punch was not accepted.',
      );
    }
  }, [geo.sample, onPunched, openFrom, type]);

  const handleCaptured = useCallback(
    (photoAssetId: string) => {
      photoAssetIdRef.current = photoAssetId;
      capturedAtRef.current = new Date().toISOString();
      void send();
    },
    [send],
  );

  // One flag per real fault, not one flag for every fault. A timeout is not
  // a refused permission, and telling an employee their location is off when
  // it is merely slow is what made this undiagnosable.
  const geoBlocked = geo.phase === 'failed';

  // Phone only: the QR handoff is created when asked for, then stays mounted
  // until this screen closes, so switching back to the camera and forth again
  // never cancels and replaces it.
  const [qrRequested, setQrRequested] = useState(false);
  const [qrShown, setQrShown] = useState(false);
  const showQr = () => { setQrRequested(true); setQrShown(true); };

  const capturing = phase === 'location' || phase === 'photo';
  const bigButton = 'min-h-[56px] rounded-xl px-4 py-3 text-lg font-semibold';
  const primaryBtn = `apex-btn-primary ${bigButton}`;
  const outlineBtn = `${bigButton} border border-[var(--accent)] bg-white text-[var(--accent)] dark:bg-transparent`;
  // Floats over the camera; dark glass so it reads on any picture.
  const closeOnCamera = (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/45 text-white"
    >
      <X size={22} aria-hidden="true" />
    </button>
  );
  const safeArea = {
    paddingTop: 'max(12px, env(safe-area-inset-top))',
    paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
    paddingLeft: 'max(16px, env(safe-area-inset-left))',
    paddingRight: 'max(16px, env(safe-area-inset-right))',
  } as const;

  // While location is still being found the camera is already live, but the
  // capture button waits for it. A failure replaces the capture button with
  // the reason and, where it can help, Try again.
  const captureGate = !geoBlocked && geo.phase !== 'ready' ? { label: 'Getting your location…' } : null;
  // On a phone the person is already holding their phone: the shared message's
  // closing "or use your phone" is dropped there, and "Show QR code instead"
  // below the bar is the alternative offered.
  const locationMessage = isPhone
    ? (geo.message ?? '').replace(/,?\s*or use your phone\.?\s*$/i, '.')
    : geo.message;
  const locationFailure = geoBlocked ? (
    <div className="flex flex-col gap-2">
      <p role="alert" className="text-base font-medium text-red-700 dark:text-red-400">{locationMessage}</p>
      {/* Try again for every failure that a retry can fix. That includes a
          refused permission: once the person allows location in the browser's
          settings, Try again succeeds. Only "not supported" cannot change. */}
      {geo.failure === 'LOCATION_NOT_SUPPORTED' ? null : (
        <button type="button" onClick={() => void geo.locate()} className={primaryBtn}>
          Try again
        </button>
      )}
      {isPhone ? null : (
        <p className="apex-text-subtle text-base">
          Or use the QR code on the right: your phone does not need this computer&rsquo;s location.
        </p>
      )}
    </div>
  ) : null;
  // Phone: close and ONE button, "Scan QR code", over the camera.
  // Laptop: close and the screen's name; the QR code has its own quarter.
  const cameraTopBar = (
    <>
      {closeOnCamera}
      {isPhone ? (
        <button
          type="button"
          onClick={showQr}
          className="apex-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-base font-semibold"
        >
          <QrCode size={18} aria-hidden="true" />
          Scan QR code
        </button>
      ) : (
        <span className="rounded-full bg-black/45 px-4 py-2 text-base font-semibold text-white">{TITLES[type]}</span>
      )}
    </>
  );

  return (
    <ModalPortal>
      {/* ONE fixed, full-screen punch screen on every device. Nothing inside
          scrolls while the photo is taken: the camera fills its box edge to
          edge and its buttons float over it, clear of the notch and home bar.
          Phone: the camera is the whole screen. Laptop: camera 3/4, QR 1/4. */}
      <div className="fixed inset-0 z-50 overflow-hidden overscroll-none" style={{ height: 'calc(100dvh / var(--apex-zoom, 1))' }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="punch-screen-title"
        data-punch-frame=""
        className="relative flex h-full w-full overflow-hidden overscroll-none bg-black"
        style={{ touchAction: 'none' }}
      >
        <h2 id="punch-screen-title" className="sr-only">{TITLES[type]}</h2>

          {/*
            TWO INDEPENDENT CAPTURE PATHS, not a path and a fallback.
            ──────────────────────────────────────────────────────────────────
            The QR handoff is mounted exactly ONCE, under one condition that
            does not change with location -> photo, so it SURVIVES that
            transition. The QR used to be written out twice, in two separate
            phase branches, which unmounted one and mounted the other every
            time the phase changed -- cancelling the live handoff and creating
            a replacement.

            Desktop: mounted when the screen opens, as a side panel.
            Phone: mounted on the first "Scan QR code", then kept
            (hidden behind the camera when the person goes back to it).
            Nothing in the QR path reads the location or the camera.
          */}
          {capturing && (
            <section data-punch-camera="" className={`relative min-h-0 min-w-0 flex-1 ${isPhone && qrShown ? 'invisible' : ''}`}>
              <AttendanceCamera
                layout="frame"
                topBar={cameraTopBar}
                onCaptured={handleCaptured}
                captureGate={captureGate}
                actionsOverride={locationFailure}
              />
            </section>
          )}

          {capturing && (!isPhone || qrRequested) && (
            <aside
              data-punch-qr=""
              className={isPhone
                ? (qrShown ? 'absolute inset-0 flex items-center justify-center bg-white dark:bg-gray-900' : 'hidden')
                : 'relative flex w-1/4 min-w-[260px] shrink-0 items-center justify-center bg-white dark:bg-gray-900'}
              style={safeArea}
            >
              {/* Nothing here scrolls either. A phone held sideways puts the QR
                  and its button side by side, and the QR shrinks on a short
                  screen, so it always fits. */}
              <div className="flex w-full flex-col items-center gap-4 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:justify-center [@media(max-height:500px)]:gap-8">
                {isPhone ? null : (
                  // Reads as a choice, not as a consolation.
                  <span className="apex-text-subtle text-sm font-semibold uppercase tracking-widest">or</span>
                )}
                <PunchHandoffQr type={type} onCompleted={onClose} />
                {isPhone ? (
                  <button type="button" onClick={() => setQrShown(false)} className={`${outlineBtn} w-full max-w-sm [@media(max-height:500px)]:w-56`}>
                    Back to camera
                  </button>
                ) : null}
              </div>
              {isPhone ? (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="absolute flex h-11 w-11 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                  style={{ top: 'max(12px, env(safe-area-inset-top))', left: 'max(12px, env(safe-area-inset-left))' }}
                >
                  <X size={22} aria-hidden="true" />
                </button>
              ) : null}
            </aside>
          )}

          {!capturing && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 overflow-hidden bg-white text-center dark:bg-gray-900" style={safeArea}>
              {phase === 'submitting' && (
                <p className="text-lg text-gray-600 dark:text-gray-300">Recording your punch…</p>
              )}

              {phase === 'done' && result && (
                <>
                  <p className="text-xl font-semibold text-green-600 dark:text-green-400">
                    {type === 'PUNCH_IN' ? 'Punched in' : 'Punched out'}
                  </p>
                  {REVIEW_VERDICTS.includes(result.locationVerification) && (
                    // Recorded, flagged, and nothing more. Attendance outcomes are
                    // decided by HR against policy, never announced by this screen.
                    <p className="max-w-md rounded-lg bg-amber-50 px-3 py-2 text-lg text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                      Location needs review. Your punch was recorded and will be checked by HR.
                    </p>
                  )}
                  <button onClick={onClose} className={`${primaryBtn} w-full max-w-xs`}>
                    Done
                  </button>
                </>
              )}

              {phase === 'failed' && (
                <>
                  <p role="alert" className="max-w-md text-lg font-medium text-red-700 dark:text-red-400">{error}</p>
                  <div className="flex w-full max-w-md gap-3">
                    {canRetry && (
                      <button onClick={() => void send()} className={`${primaryBtn} flex-1`}>
                        Try again
                      </button>
                    )}
                    <button onClick={onClose} className={`${outlineBtn} flex-1`}>
                      Close
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
      </div>
      </div>
      <RemediationDialog {...remediation.dialogProps} />
    </ModalPortal>
  );
}
