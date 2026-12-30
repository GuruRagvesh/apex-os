'use client';

import { Camera, RotateCcw } from 'lucide-react';
import { api, unwrap as r } from '@apex/shared-auth';
import { MIRROR_PREVIEW_CLASS } from '@/components/attendance/AttendanceCamera';
import { useAttendanceCamera } from '@/components/attendance/useAttendanceCamera';
import { formatMoment, type FormSignatureFile } from './asset-form-shared';
import { useAuthedFile } from './asset-form-signature';

/**
 * Signing an asset form with a live photo of the employee, like Punch in (owner,
 * 28 Dec 2026). It replaced draw / type / tick box on every asset form. As with
 * Punch in there is deliberately no file picker: the photo is taken now.
 */

/** Saves the photo on the form and gives its id, which the submit then names. */
export async function uploadEmployeePhoto(formId: string, photo: Blob): Promise<string> {
  const body = new FormData();
  body.append('photo', photo, 'photo.jpg');
  const saved = await r<FormSignatureFile>(api.post(`/asset-forms/${encodeURIComponent(formId)}/photo`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 }));
  return saved.id;
}

/** The same bordered box before, during and after the photo, so nothing moves. */
const FRAME = 'aspect-[4/3] w-full rounded-control border border-[var(--accent-border)] bg-[var(--accent-subtle)] object-cover';

/** The live camera: open, take, retake. `onChange` gets the photo, or null while there is none. */
export function EmployeePhotoCamera({ label, onChange }: { label: string; onChange: (photo: Blob | null) => void }) {
  const cam = useAttendanceCamera();
  const live = cam.status === 'starting' || cam.status === 'ready';
  const message = cam.status === 'permission-denied' ? 'Camera access is blocked. Allow the camera for Apex in your browser, then try again.' : cam.error;
  const take = async () => { const photo = await cam.capture(); if (photo) onChange(photo); };
  const again = () => { onChange(null); cam.retake(); };
  return (
    <div className="grid w-full max-w-sm content-start gap-2" role="group" aria-label={label}>
      <span className="apex-label">{label} <span className="text-[var(--danger-text)]">*</span></span>
      {cam.previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cam.previewUrl} alt={label} className={FRAME} />
      ) : live ? (
        <video ref={cam.videoRef} playsInline muted autoPlay className={`${FRAME} ${MIRROR_PREVIEW_CLASS}`} />
      ) : (
        <div className={`${FRAME} grid place-items-center text-[var(--accent-text)]`}><Camera size={32} aria-hidden="true" /></div>
      )}
      {message && <p role="alert" className="text-sm text-[var(--danger-text)]">{message}</p>}
      {(cam.status === 'unavailable' || cam.status === 'permission-denied') && <p className="text-xs text-[var(--text-secondary)]">No camera here? Open this form on your phone.</p>}
      {cam.previewUrl ? (
        <button type="button" onClick={again} className="apex-btn apex-btn-secondary inline-flex w-fit items-center gap-2 rounded-control"><RotateCcw size={14} /> Retake</button>
      ) : live ? (
        <button type="button" disabled={cam.status !== 'ready'} onClick={() => void take()} className="apex-btn apex-btn-primary inline-flex w-fit items-center gap-2 rounded-control disabled:opacity-50"><Camera size={14} /> {cam.status === 'ready' ? 'Take photo' : 'Starting camera…'}</button>
      ) : (
        <button type="button" onClick={() => void cam.start()} className="apex-btn apex-btn-primary inline-flex w-fit items-center gap-2 rounded-control"><Camera size={14} /> {cam.error ? 'Try again' : 'Open camera'}</button>
      )}
    </div>
  );
}

/** The photo saved on this form. Each form shows only its own (owner, 29 Dec 2026). */
export function SavedFormPhoto({ formId, photoId, label, takenAt }: { formId: string; photoId: string; label: string; takenAt?: string | null }) {
  const url = useAuthedFile(`/asset-forms/${formId}/signatures/${photoId}/image`);
  return (
    <figure className="m-0 grid w-full max-w-sm content-start gap-2">
      <figcaption className="apex-label">{label}</figcaption>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={label} className={FRAME} /> : <div className={`${FRAME} animate-pulse`} />}
      {takenAt && <span className="text-xs text-[var(--text-secondary)]">{formatMoment(takenAt)}</span>}
    </figure>
  );
}
