'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, ImageOff, X } from 'lucide-react';
import { ModalPortal } from '../../ui/ModalPortal';
import { getOwnPunchPhoto, punchPhotoMirrorStyle, type PersonPunchPhoto } from '../../attendance/punch-photo-api';
import s from './home-calendar.module.css';

type PhotoState = 'NO_PUNCH' | 'LOADING' | 'READY' | 'NONE' | 'UNAVAILABLE';

/**
 * The round punch photo in the Home day pop-up's punch in / punch out tiles.
 *
 * Clicking it opens the photo in a small pop-up of its own, in the photo's own
 * shape (square from a laptop, tall from a phone). Two sources:
 *  - `evidenceId`: the signed-in person's own punch. The signed URL is minted only
 *    when the tile scrolls into view, is held in memory only, and is never persisted.
 *  - `person`: a team member's punch, as a leader sees it. The server already checked
 *    the leader's scope and returned a short-lived URL (or why there is none).
 */
export function TinyPunchPhoto({
  evidenceId,
  evidenceLoading = false,
  person,
  hasPunch,
  label,
  large = false,
}: {
  evidenceId?: string | null;
  /** The person's own punches for the day are still being read. */
  evidenceLoading?: boolean;
  person?: { loading: boolean; failed: boolean; punch: PersonPunchPhoto | null | undefined };
  /** Whether this punch happened at all (a time is shown next to the tile). */
  hasPunch: boolean;
  label: string;
  large?: boolean;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [ownUrl, setOwnUrl] = useState<string | null>(null);
  const [ownMirror, setOwnMirror] = useState(false);
  const [ownFailed, setOwnFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const own = person === undefined;

  useEffect(() => {
    if (!own || !evidenceId || visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '120px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [own, evidenceId, visible]);

  useEffect(() => {
    if (!own || !visible || !evidenceId) return;
    let cancelled = false;
    getOwnPunchPhoto(evidenceId)
      .then((p) => { if (!cancelled) { setOwnUrl(p.url); setOwnMirror(p.mirror); } })
      .catch(() => { if (!cancelled) setOwnFailed(true); });
    return () => { cancelled = true; };
  }, [own, visible, evidenceId]);

  const url = own ? ownUrl : person?.punch?.url ?? null;
  // Older photos are flipped on screen so every photo looks as it did in the camera (owner, 18 Dec 2026).
  const mirrorStyle = punchPhotoMirrorStyle(own ? ownMirror : person?.punch?.mirror);
  let state: PhotoState;
  if (own) {
    state = evidenceId
      ? ownFailed ? 'UNAVAILABLE' : ownUrl ? 'READY' : 'LOADING'
      : !hasPunch ? 'NO_PUNCH' : evidenceLoading ? 'LOADING' : 'NONE';
  } else if (person!.loading) {
    state = hasPunch ? 'LOADING' : 'NO_PUNCH';
  } else if (person!.failed) {
    state = hasPunch ? 'UNAVAILABLE' : 'NO_PUNCH';
  } else if (!person!.punch) {
    state = hasPunch ? 'NONE' : 'NO_PUNCH';
  } else {
    state = person!.punch.photo === 'AVAILABLE' && person!.punch.url ? 'READY' : person!.punch.photo === 'NONE' ? 'NONE' : 'UNAVAILABLE';
  }
  if (state === 'READY' && imageFailed) state = 'UNAVAILABLE';

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    // Capture phase, so the day pop-up underneath stays open while this one closes.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  const className = [s.photo, large ? s.photoLarge : '', state !== 'NO_PUNCH' ? s.photoButton : ''].join(' ');
  const icon = large ? 20 : 11;

  if (state === 'NO_PUNCH') {
    return <span className={className} title={`${label}: no punch`} aria-label={`${label}: no punch`}><Camera size={icon} aria-hidden="true" /></span>;
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={className}
        title={`View ${label} photo`}
        aria-label={`View ${label} photo`}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        {state === 'READY' && url
          ? <img src={url} alt="" style={mirrorStyle} onError={() => setImageFailed(true)} />
          : state === 'UNAVAILABLE' ? <ImageOff size={icon} aria-hidden="true" /> : <Camera size={icon} aria-hidden="true" />}
      </button>
      {open && (
        <ModalPortal>
          <div
            className={s.zoomBackdrop}
            data-punch-photo-viewer=""
            onClick={(e) => { e.stopPropagation(); setOpen(false); }}
            role="dialog"
            aria-modal="true"
            aria-label={`${label} photo`}
          >
            <figure className={s.zoom} onClick={(e) => e.stopPropagation()}>
              <button type="button" className={s.zoomClose} onClick={() => setOpen(false)} aria-label="Close photo"><X size={16} /></button>
              {state === 'READY' && url ? (
                <img src={url} alt={`${label} photo`} style={mirrorStyle} onError={() => setImageFailed(true)} />
              ) : (
                <div className={s.zoomEmpty}>
                  {state === 'LOADING' ? <Camera size={28} aria-hidden="true" /> : <ImageOff size={28} aria-hidden="true" />}
                  <span>
                    {state === 'LOADING' && 'Loading the photo…'}
                    {state === 'NONE' && 'No photo was taken for this punch.'}
                    {state === 'UNAVAILABLE' && 'This photo could not be loaded right now.'}
                  </span>
                </div>
              )}
              <figcaption>{label}</figcaption>
            </figure>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
