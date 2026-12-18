'use client';

import { useEffect, type ReactNode } from 'react';
import { useAttendanceCamera } from './useAttendanceCamera';

/**
 * The live preview is mirrored, like a selfie camera or a mirror, because that
 * is what people expect to see. The stored photo matches it: useAttendanceCamera
 * draws the frame mirrored, so the saved photo looks exactly like the preview
 * at the moment it was taken (owner, 18 Dec 2026; it used to be stored
 * unmirrored, which looked reversed). The still shown after capture is that
 * stored image, so it is not flipped again. Only the live video is flipped
 * here; buttons and messages are its siblings, so they are never flipped.
 */
export const MIRROR_PREVIEW_CLASS = '-scale-x-100';

/**
 * Reusable live-capture surface for attendance punch (PE-3).
 *
 * A primitive, not a screen. PE-4 composes it with GPS and the Workday action;
 * this component only produces a server photo asset id and hands it upward.
 *
 * Two layouts, never two capture paths:
 *  - `card` (default): a 4:3 box with the buttons below. The phone handoff page.
 *  - `frame`: fills its parent edge to edge, like a mirror. The buttons float
 *    over the bottom of the picture (and `topBar` over the top), clear of the
 *    notch and home bar, so nothing moves while the photo is taken. The punch
 *    screen and the phone handoff page.
 *
 * There is deliberately no file input anywhere in this component.
 */
export function AttendanceCamera({
  onCaptured,
  onCancel,
  handoff,
  layout = 'card',
  captureGate = null,
  actionsOverride = null,
  footer = null,
  topBar = null,
}: {
  onCaptured: (photoAssetId: string) => void;
  onCancel?: () => void;
  /** Set only on the phone handoff page, which uploads without a session. */
  handoff?: { handoffId: string; handoffToken: string } | null;
  layout?: 'card' | 'frame';
  /** `frame` only: laid over the top edge of the camera (close, Scan QR code). */
  topBar?: ReactNode;
  /** While set, the capture button stays disabled and shows this label (e.g. waiting for location). */
  captureGate?: { label: string } | null;
  /** Shown in place of the capture button while the camera is not yet captured (e.g. a location failure). */
  actionsOverride?: ReactNode;
  /** Below the buttons, inside the bottom bar. */
  footer?: ReactNode;
}) {
  const cam = useAttendanceCamera(handoff);
  const frame = layout === 'frame';

  useEffect(() => {
    void cam.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUse = async () => {
    const id = await cam.upload();
    if (id) onCaptured(id);
  };

  // Layout only changes boxes and buttons, never what is captured.
  const btn = 'py-2.5 text-sm';

  const blocked =
    cam.status === 'permission-denied' ||
    cam.status === 'unavailable' ||
    cam.status === 'error';
  const beforeCapture = !blocked && cam.status !== 'captured' && cam.status !== 'uploading';
  const media = frame ? 'absolute inset-0 h-full w-full object-cover' : 'h-full w-full object-cover';

  if (frame) {
    // The camera fills the whole box edge to edge (under a notch too); the
    // controls float over it and keep clear of the notch and home bar.
    const waiting = beforeCapture && (cam.status !== 'ready' || !!captureGate);
    const waitLabel = captureGate?.label ?? 'Starting camera…';
    const wideBtn = 'min-h-[56px] w-full rounded-xl px-4 py-3 text-lg font-semibold';
    const outlineBtn = `${wideBtn} border border-[var(--accent)] bg-white text-[var(--accent)]`;
    return (
      <div className="relative h-full w-full overflow-hidden bg-black">
        {cam.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cam.previewUrl} alt="Captured photo preview" className={media} />
        ) : (
          <video ref={cam.videoRef} playsInline muted autoPlay className={`${media} ${MIRROR_PREVIEW_CLASS}`} />
        )}

        {topBar ? (
          <div
            className="absolute inset-x-0 top-0 flex items-center justify-between gap-3"
            style={{
              paddingTop: 'max(12px, env(safe-area-inset-top))',
              paddingLeft: 'max(12px, env(safe-area-inset-left))',
              paddingRight: 'max(12px, env(safe-area-inset-right))',
            }}
          >
            {topBar}
          </div>
        ) : null}

        <div
          className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/60 to-transparent pt-10"
          style={{
            paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
            paddingLeft: 'max(16px, env(safe-area-inset-left))',
            paddingRight: 'max(16px, env(safe-area-inset-right))',
          }}
        >
          {cam.error && (
            <p role="alert" className="max-w-md rounded-xl bg-white px-4 py-3 text-center text-base font-medium text-red-700">
              {cam.error}
            </p>
          )}

          {beforeCapture && actionsOverride ? (
            <div className="w-full max-w-md rounded-xl bg-white p-4 text-left dark:bg-gray-900">{actionsOverride}</div>
          ) : (
            <>
              {/* One wide "Take photo" button on every screen: easy to hit with a
                  thumb or a mouse. While it waits it says why. */}
              {beforeCapture && (
                <div className="w-full max-w-md">
                  <button
                    type="button"
                    onClick={() => void cam.capture()}
                    disabled={waiting}
                    aria-live="polite"
                    className={`apex-btn-primary ${wideBtn}`}
                  >
                    {waiting ? waitLabel : 'Take photo'}
                  </button>
                </div>
              )}

              {cam.status === 'captured' && (
                // Side by side, or stacked (main action on top) on the narrowest phones.
                <div className="flex w-full max-w-md flex-col-reverse gap-3 min-[340px]:flex-row">
                  <button type="button" onClick={cam.retake} className={outlineBtn}>Retake</button>
                  <button type="button" onClick={() => void handleUse()} className={`apex-btn-primary ${wideBtn}`}>Use this photo</button>
                </div>
              )}

              {cam.status === 'uploading' && (
                <div className="w-full max-w-md">
                  <button type="button" disabled className={`apex-btn-primary ${wideBtn}`}>Uploading…</button>
                </div>
              )}

              {blocked && (
                <div className="w-full max-w-md">
                  <button type="button" onClick={() => void cam.start()} className={`apex-btn-primary ${wideBtn}`}>Try again</button>
                </div>
              )}
            </>
          )}

          {footer}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-xl bg-black aspect-[4/3]">
        {cam.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cam.previewUrl} alt="Captured photo preview" className={media} />
        ) : (
          <video
            ref={cam.videoRef}
            playsInline
            muted
            autoPlay
            className={`${media} ${MIRROR_PREVIEW_CLASS}`}
          />
        )}
      </div>

      <div className="flex flex-col gap-3">
        {cam.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {cam.error}
          </p>
        )}

        {beforeCapture && actionsOverride ? (
          actionsOverride
        ) : (
          <div className="flex gap-2">
            {cam.status === 'ready' && !captureGate && (
              <button
                type="button"
                onClick={() => void cam.capture()}
                className={`flex-1 rounded-lg bg-blue-600 ${btn} font-medium text-white hover:bg-blue-700`}
              >
                Take photo
              </button>
            )}

            {cam.status === 'captured' && (
              <>
                <button
                  type="button"
                  onClick={cam.retake}
                  className={`flex-1 rounded-lg border border-gray-300 ${btn} font-medium dark:border-gray-600`}
                >
                  Retake
                </button>
                <button
                  type="button"
                  onClick={() => void handleUse()}
                  className={`flex-1 rounded-lg bg-green-600 ${btn} font-medium text-white hover:bg-green-700`}
                >
                  Use this photo
                </button>
              </>
            )}

            {cam.status === 'uploading' && (
              <button
                type="button"
                disabled
                className={`flex-1 rounded-lg bg-green-600/60 ${btn} font-medium text-white`}
              >
                Uploading…
              </button>
            )}

            {blocked && (
              <button
                type="button"
                onClick={() => void cam.start()}
                className={`flex-1 rounded-lg border border-gray-300 ${btn} font-medium dark:border-gray-600`}
              >
                Try again
              </button>
            )}

            {onCancel && (
              <button
                type="button"
                onClick={() => {
                  cam.stop();
                  onCancel();
                }}
                className={`rounded-lg px-4 ${btn} font-medium text-gray-600 dark:text-gray-300`}
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {footer}
      </div>
    </div>
  );
}
