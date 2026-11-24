'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Laptop } from 'lucide-react';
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
  // On a phone the punch takes the whole screen and the camera fills it.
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

  return (
    <ModalPortal>
      <div className={isPhone ? 'fixed inset-0 z-50 flex bg-black/50' : 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'}>
      <div
        className={isPhone
          ? 'h-[100dvh] w-full overflow-y-auto bg-white px-4 dark:bg-gray-900'
          : 'w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900'}
        style={isPhone ? { paddingTop: 'max(12px, env(safe-area-inset-top))', paddingBottom: 'max(12px, env(safe-area-inset-bottom))' } : undefined}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
              {TITLES[type]}
            </h2>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              A live photo and your current location are recorded with this punch.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={phase === 'submitting'}
            className={`rounded-lg text-gray-400 hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-gray-800 ${isPhone ? 'h-12 w-12 text-xl' : 'px-2 py-1 text-sm'}`}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/*
          TWO INDEPENDENT CAPTURE PATHS, not a path and a fallback.
          ────────────────────────────────────────────────────────────────────
          Both columns are rendered under ONE condition, so the phone column is
          mounted exactly once and SURVIVES the location -> photo transition.

          That is not a cosmetic detail. The QR used to be written out twice, in
          two separate `phase === ...` branches, which meant React unmounted one
          and mounted the other every time the phase changed -- cancelling the
          live handoff and creating a replacement. Combined with an unmemoised
          `onCompleted`, the employee was frequently looking at a QR that had
          already been cancelled.

          The employee may choose the phone at any moment. Nothing here waits
          for geolocation, and nothing here waits for the camera: the phone
          column does not read `geo` at all.
        */}
        {(phase === 'location' || phase === 'photo') && (
          <div className="grid gap-5 md:grid-cols-2 md:divide-x md:divide-[var(--border-secondary)]">
            <div className="md:pr-5">
              <div className="mb-2 flex items-center justify-center gap-1.5">
                <Laptop size={14} className="apex-text-subtle" />
                <span className="apex-text text-xs font-semibold">Use this device</span>
              </div>

              {phase === 'location' ? (
                <div className="py-6 text-center">
                  {geoBlocked ? (
                    <>
                      <p className="text-sm font-medium text-red-600 dark:text-red-400">
                        {geo.message}
                      </p>
                      {/* Only a refused permission is worth explaining as a
                          setting. A timeout or an unavailable position is
                          transient, and the phone beside it is usually the
                          faster answer. */}
                      {!geo.terminal && (
                        <button
                          onClick={() => void geo.locate()}
                          className="mt-4 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white dark:bg-gray-100 dark:text-gray-900"
                        >
                          Try again
                        </button>
                      )}
                      <p className="apex-text-subtle mt-3 text-[11px]">
                        Or finish on your phone instead — it does not need this device&rsquo;s
                        location.
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-gray-600 dark:text-gray-300">
                      Getting your location…
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    Location captured
                    {geo.sample?.accuracyMeters != null &&
                      ` · accurate to about ${Math.round(geo.sample.accuracyMeters)} m`}
                  </p>
                  <AttendanceCamera onCaptured={handleCaptured} onCancel={onClose} fullScreen={isPhone} />
                </>
              )}
            </div>

            <div className="relative md:pl-5">
              {/* Reads as a choice, not as a consolation. */}
              <span className="apex-text-subtle absolute -top-3 left-1/2 hidden -translate-x-1/2 bg-white px-2 text-[10px] font-semibold uppercase tracking-widest md:block dark:bg-gray-900">
                or
              </span>
              <PunchHandoffQr type={type} onCompleted={onClose} />
            </div>
          </div>
        )}

        {phase === 'submitting' && (
          <p className="py-8 text-center text-sm text-gray-600 dark:text-gray-300">
            Recording your punch…
          </p>
        )}

        {phase === 'done' && result && (
          <div className="py-6 text-center">
            <p className="text-sm font-semibold text-green-600 dark:text-green-400">
              {type === 'PUNCH_IN' ? 'Punched in' : 'Punched out'}
            </p>
            {REVIEW_VERDICTS.includes(result.locationVerification) && (
              // Recorded, flagged, and nothing more. Attendance outcomes are
              // decided by HR against policy, never announced by this screen.
              <p className="mx-auto mt-3 max-w-xs rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                Location needs review. Your punch was recorded and will be checked by HR.
              </p>
            )}
            <button
              onClick={onClose}
              className="mt-5 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white dark:bg-gray-100 dark:text-gray-900"
            >
              Done
            </button>
          </div>
        )}

        {phase === 'failed' && (
          <div className="py-6 text-center">
            <p className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p>
            <div className="mt-4 flex justify-center gap-2">
              {canRetry && (
                <button
                  onClick={() => void send()}
                  className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white dark:bg-gray-100 dark:text-gray-900"
                >
                  Try again
                </button>
              )}
              <button
                onClick={onClose}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 dark:border-gray-700 dark:text-gray-300"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
      <RemediationDialog {...remediation.dialogProps} />
    </ModalPortal>
  );
}
