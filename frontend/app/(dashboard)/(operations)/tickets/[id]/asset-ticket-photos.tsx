'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { assetPhotosApi, PHOTO_MAX_COUNT, PHOTO_TYPES, photoProblem, photoSize, uploadPhotos, type RequestPhoto } from '../../../../../components/hr-management/assets/assets-api';
import { httpMessage } from '../../../../../components/hr-management/http-error';

/**
 * Photos on an asset request (Block 7 item 3b). Shown only to the people the server
 * allows (the requester, HR and admins). Downloads go through the authenticated API
 * as a blob; there is never a link to the file. Remove shows only where the server
 * says the person may (the uploader, before HR decides).
 */
export function AssetTicketPhotos({ requestId, canAdd }: { requestId: string; canAdd: boolean }) {
  const qc = useQueryClient();
  const key = ['asset-ticket-photos', requestId];
  const photos = useQuery({ queryKey: key, queryFn: () => assetPhotosApi.list(requestId), retry: false, meta: { persist: false } });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const rows = photos.data ?? [];

  const add = async (files: File[]) => {
    const ok: File[] = [];
    const problems: string[] = [];
    for (const file of files) {
      const problem = photoProblem(file) ?? (rows.length + ok.length >= PHOTO_MAX_COUNT ? `At most ${PHOTO_MAX_COUNT} photos per request.` : null);
      if (problem) problems.push(`${file.name}: ${problem}`);
      else ok.push(file);
    }
    setBusy(true);
    try {
      const failed = ok.length ? await uploadPhotos(requestId, ok, assetPhotosApi.upload) : [];
      setErrors([...problems, ...failed]);
      if (ok.length > failed.length) toast.success(ok.length - failed.length === 1 ? 'Photo added' : 'Photos added');
    } finally {
      setBusy(false);
      await qc.invalidateQueries({ queryKey: key });
    }
  };
  const save = (photo: RequestPhoto) => assetPhotosApi.download(requestId, photo).catch(() => toast.error('Could not download the photo. Try again.'));
  const remove = async (photo: RequestPhoto) => {
    try {
      await assetPhotosApi.remove(requestId, photo.id);
      toast.success('Photo removed');
    } catch (error) {
      toast.error(httpMessage(error) ?? 'Could not remove the photo');
    } finally {
      await qc.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div className="mt-4 border-t border-[var(--border-primary)] pt-3" aria-label="Photos">
      <h3 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">Photos</h3>
      {photos.isLoading ? <p className="text-sm text-[var(--text-tertiary)]">Loading photos…</p>
        : photos.isError ? <p className="text-sm text-[var(--danger-text)]">Photos could not load.</p>
        : rows.length === 0 ? <p className="text-sm text-[var(--text-tertiary)]">No photos.</p>
        : (
          <ul className="space-y-1.5">
            {rows.map((photo) => (
              <li key={photo.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-[var(--text-primary)]">{photo.fileName}</span>
                <span className="text-xs text-[var(--text-tertiary)]">{photoSize(photo.sizeBytes)}{photo.uploadedBy ? ` · added by ${photo.uploadedBy}` : ''}</span>
                <button type="button" className="apex-btn text-xs" aria-label={`Download ${photo.fileName}`} onClick={() => void save(photo)}>Download</button>
                {photo.canDelete && <button type="button" className="apex-btn text-xs text-[var(--danger-text)]" aria-label={`Remove ${photo.fileName}`} onClick={() => void remove(photo)}>Remove</button>}
              </li>
            ))}
          </ul>
        )}
      {canAdd && rows.length < PHOTO_MAX_COUNT && (
        <label className="mt-2 block text-xs text-[var(--text-secondary)]">
          Add photo
          <input type="file" className="mt-1 block text-xs" accept={PHOTO_TYPES.join(',')} multiple disabled={busy} onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void add(files); }} />
        </label>
      )}
      {canAdd && <p className="mt-1 text-xs text-[var(--text-tertiary)]">JPEG, PNG or WebP, up to {PHOTO_MAX_COUNT} photos, 5 MB each.</p>}
      {errors.map((line) => <p key={line} role="alert" className="mt-1 text-xs text-[var(--danger-text)]">{line}</p>)}
    </div>
  );
}
