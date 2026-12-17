'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  const isPhone = useIsPhone();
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
  const bigButton = 'min-h-[56px] rounded-lg px-4 py-3 text-lg font-medium';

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
      <p role="alert" className="text-lg font-medium text-red-600 dark:text-red-400">{locationMessage}</p>
      {/* Try again for every failure that a retry can fix. That includes a
          refused permission: once the person allows location in the browser's
          settings, Try again succeeds. Only "not supported" cannot change. */}
      {geo.failure === 'LOCATION_NOT_SUPPORTED' ? null : (
        <button type="button" onClick={() => void geo.locate()} className={`${bigButton} bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900`}>
          Try again
        </button>
      )}
      {isPhone ? null : (
        <p className="apex-text-subtle text-lg">
          Or use the QR code on the right: your phone does not need this computer&rsquo;s location.
        </p>
      )}
    </div>
  ) : null;
  const phoneQrLink = isPhone ? (
    <button type="button" onClick={showQr} className="apex-text-subtle min-h-[56px] text-lg underline underline-offset-4">
      Show QR code instead
    </button>
  ) : null;

  return (
    <ModalPortal>
      {/* ONE fixed, full-screen punch screen on every device. Nothing inside
          scrolls: the camera fills the space between a fixed top bar and a
          fixed bottom bar, so it never moves while the photo is taken. */}
      <div className="fixed inset-0 z-50 overflow-hidden overscroll-none" style={{ height: 'calc(100dvh / var(--apex-zoom, 1))' }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="punch-screen-title"
        data-punch-frame=""
        className="flex h-full w-full flex-col overflow-hidden overscroll-none bg-white dark:bg-gray-900"
        style={{
          touchAction: 'none',
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <header className="flex min-h-[72px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-secondary)] px-4 py-2">
          <div className="min-w-0">
            <h2 id="punch-screen-title" className="text-xl font-semibold text-gray-900 dark:text-gray-100">
              {TITLES[type]}
            </h2>
            <p className="text-lg leading-snug text-gray-500 dark:text-gray-400">
              A live photo and your location are recorded
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={phase === 'submitting'}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg text-2xl text-gray-500 hover:bg-gray-100 disabled:opacity-40 dark:text-gray-300 dark:hover:bg-gray-800"
            aria-label="Close"
          >
            ✕
          </button>
        </header>

        <div className="relative flex min-h-0 flex-1">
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
            Phone: mounted on the first "Show QR code instead", then kept
            (hidden behind the camera when the person goes back to it).
            Nothing in the QR path reads the location or the camera.
          */}
          {capturing && (
            <section data-punch-camera="" className={`flex min-h-0 flex-1 flex-col ${isPhone && qrShown ? 'invisible' : ''}`}>
              <AttendanceCamera
                layout="frame"
                onCaptured={handleCaptured}
                captureGate={captureGate}
                actionsOverride={locationFailure}
                footer={phoneQrLink}
              />
            </section>
          )}

          {capturing && (!isPhone || qrRequested) && (
            <aside
              data-punch-qr=""
              className={isPhone
                ? (qrShown ? 'absolute inset-0 flex flex-col items-center justify-center gap-4 overflow-hidden bg-white px-4 dark:bg-gray-900' : 'hidden')
                : 'relative flex w-1/4 min-w-[280px] max-w-[480px] shrink-0 flex-col items-center justify-center gap-4 overflow-hidden border-l border-[var(--border-secondary)] px-5'}
            >
              {/* Reads as a choice, not as a consolation. */}
              {isPhone ? null : (
                <span className="apex-text-subtle text-lg font-semibold uppercase tracking-widest">or</span>
              )}
              <PunchHandoffQr type={type} onCompleted={onClose} />
              {isPhone ? (
                <button type="button" onClick={() => setQrShown(false)} className={`${bigButton} w-full border border-gray-300 dark:border-gray-600`}>
                  Back to camera
                </button>
              ) : null}
            </aside>
          )}

          {phase === 'submitting' && (
            <div className="flex flex-1 items-center justify-center px-4">
              <p className="text-lg text-gray-600 dark:text-gray-300">Recording your punch…</p>
            </div>
          )}

          {phase === 'done' && result && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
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
              <button onClick={onClose} className={`${bigButton} min-w-[200px] bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900`}>
                Done
              </button>
            </div>
          )}

          {phase === 'failed' && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
              <p role="alert" className="text-lg font-medium text-red-600 dark:text-red-400">{error}</p>
              <div className="flex w-full max-w-md gap-2">
                {canRetry && (
                  <button onClick={() => void send()} className={`${bigButton} flex-1 bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900`}>
                    Try again
                  </button>
                )}
                <button onClick={onClose} className={`${bigButton} flex-1 border border-gray-300 text-gray-700 dark:border-gray-700 dark:text-gray-300`}>
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
      <RemediationDialog {...remediation.dialogProps} />
    </ModalPortal>
  );
}
