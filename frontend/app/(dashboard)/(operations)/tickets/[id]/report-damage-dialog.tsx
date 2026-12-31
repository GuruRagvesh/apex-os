'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { assetPhotosApi, PHOTO_TYPES, photoProblem } from '../../../../../components/hr-management/assets/assets-api';
import { httpMessage } from '../../../../../components/hr-management/http-error';
import { BTN, FIELD_LABEL, OUTLINE, Popup, PRIMARY } from './asset-ui';

/** Office supplies the person has received: a short note goes to HR, with a photo if there is one to take. */
export function ReportDamageDialog({ requestId, onClose, onDone }: { requestId: string; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!note.trim()) return setError('Say what is damaged.');
    setError('');
    setBusy(true);
    try {
      await assetPhotosApi.reportDamage(requestId, photo, note.trim());
      toast.success('Sent to HR');
      onDone();
    } catch (failure) {
      setError(httpMessage(failure) ?? 'Could not send this. Try again.');
      setBusy(false);
    }
  };

  return (
    <Popup titleId="report-damage-title" title="Report damage" onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={`${BTN} ${OUTLINE}`}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void send()} className={`${BTN} ${PRIMARY}`}>{busy ? 'Sending…' : 'Send to HR'}</button>
      </>}>
      <label className="grid gap-1.5">
        <span className={FIELD_LABEL}>What is damaged? <span className="text-[var(--danger-text)]">*</span></span>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={500} placeholder="e.g. One chair leg is broken" className="apex-input w-full resize-none rounded-[12px] text-[14px]" />
      </label>
      <label className="grid gap-1.5">
        <span className={FIELD_LABEL}>Photo <span className="font-normal text-[var(--text-secondary)]">(optional)</span></span>
        <input type="file" accept={PHOTO_TYPES.join(',')} className="block w-full text-[14px] text-[var(--text-primary)]"
          onChange={(event) => { const file = event.target.files?.[0] ?? null; const problem = file ? photoProblem(file) : null; if (problem) event.target.value = ''; setPhoto(problem ? null : file); setError(problem ?? ''); }} />
      </label>
      {error && <p role="alert" className="text-[14px] text-[var(--danger-text)]">{error}</p>}
    </Popup>
  );
}
