'use client';

import { useEffect, type ReactNode } from 'react';
import { useAttendanceCamera } from './useAttendanceCamera';

/**
 * The live preview and the still shown straight after capture are mirrored,
 * like a selfie camera or a mirror, because that is what people expect to see.
 * Only these two elements are flipped. The photo that is uploaded and stored
 * is drawn from the raw video frame in useAttendanceCamera and stays a true,
 * unmirrored image: it is attendance evidence. Buttons and messages are
 * siblings of the flipped elements, so they are never flipped.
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
 *  - `frame`: fills its parent. The preview takes every pixel between the
 *    parent's top bar and this component's bottom bar, and the bottom bar has a
 *    fixed place, so nothing moves while the photo is taken. The punch screen.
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
}: {
  onCaptured: (photoAssetId: string) => void;
  onCancel?: () => void;
  /** Set only on the phone handoff page, which uploads without a session. */
  handoff?: { handoffId: string; handoffToken: string } | null;
  layout?: 'card' | 'frame';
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
  const btn = frame ? 'min-h-[56px] py-3 text-lg' : 'py-2.5 text-sm';

  const blocked =
    cam.status === 'permission-denied' ||
    cam.status === 'unavailable' ||
    cam.status === 'error';
  const beforeCapture = !blocked && cam.status !== 'captured' && cam.status !== 'uploading';
  const media = frame ? 'absolute inset-0 h-full w-full object-cover' : 'h-full w-full object-cover';

  return (
    <div className={frame ? 'flex h-full min-h-0 flex-col' : 'flex flex-col gap-3'}>
      <div className={frame ? 'relative min-h-0 flex-1 overflow-hidden bg-black' : 'relative overflow-hidden rounded-xl bg-black aspect-[4/3]'}>
        {cam.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cam.previewUrl} alt="Captured photo preview" className={`${media} ${MIRROR_PREVIEW_CLASS}`} />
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

      <div className={frame ? 'flex shrink-0 flex-col gap-2 px-4 pt-3' : 'flex flex-col gap-3'}>
        {cam.error && (
          <p role="alert" className={`${frame ? 'text-lg' : 'text-sm'} text-red-600 dark:text-red-400`}>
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

            {frame && beforeCapture && (cam.status !== 'ready' || captureGate) && (
              <button
                type="button"
                disabled
                className={`flex-1 rounded-lg bg-blue-600/50 ${btn} font-medium text-white`}
              >
                {captureGate?.label ?? 'Starting camera…'}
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
