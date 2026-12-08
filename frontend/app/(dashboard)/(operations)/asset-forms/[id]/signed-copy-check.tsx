'use client';

import { FileCheck2 } from 'lucide-react';
import type { AssetFormItem } from '../../assets/asset-form-shared';

/**
 * HR: a signed paper copy is in (SIGNED_COPY_RECEIVED). HR opens it under "Signed copies",
 * checks the signatures and completes the form. Assets HR still holds for the form block this:
 * the employee confirms them online, or HR cancels the form.
 */
export function SignedCopyCheck({ held, recipientName, remark, onRemark, busy, onComplete }: {
  held: AssetFormItem[]; recipientName: string; remark: string; onRemark: (value: string) => void; busy: boolean; onComplete: () => void;
}) {
  return (
    <section aria-labelledby="signed-copy-check-title" className="apex-card rounded-card p-4 sm:p-6">
      <h2 id="signed-copy-check-title" className="mb-2 inline-flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]"><FileCheck2 size={16} aria-hidden="true" /> Check the signed copy</h2>
      {held.length ? (
        <p className="text-sm text-[var(--text-secondary)]">
          Assets on this form are still held for {recipientName} ({held.map((item) => item.assetCode ?? 'Not recorded').join(', ')}). Ask them to confirm them online, or cancel the form.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">Open the copy under “Signed copies” and check both signatures. Completing the form records you as the checker; nothing moves in Inventory.</p>
          <label className="grid gap-1.5">
            <span className="apex-label">Admin remark <span className="font-normal text-[var(--text-tertiary)]">(optional)</span></span>
            <textarea value={remark} maxLength={500} rows={2} onChange={(event) => onRemark(event.target.value)} className="apex-input rounded-control px-3 py-2 text-sm" />
          </label>
          <div className="flex justify-end">
            <button type="button" disabled={busy} onClick={onComplete} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{busy ? 'Saving…' : 'Signed copy checked: complete form'}</button>
          </div>
        </div>
      )}
    </section>
  );
}
