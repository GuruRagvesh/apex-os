'use client';
import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { canDismissModal, type ModalDismissPolicy } from '@apex/shared-ui';
import { ModalPortal } from '../ui/ModalPortal';
import s from './qc.module.css';
/** `closeOnOutside` is retained as a compatibility alias for an informational dialog. */
export function AttendanceDialog(props: { title: string; onClose: () => void; children: React.ReactNode; dismissPolicy?: ModalDismissPolicy; closeOnOutside?: boolean }) {
  return <ModalPortal><DialogContent {...props} /></ModalPortal>;
}
function DialogContent({ title, onClose, children, dismissPolicy, closeOnOutside = false }: { title: string; onClose: () => void; children: React.ReactNode; dismissPolicy?: ModalDismissPolicy; closeOnOutside?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const policy: ModalDismissPolicy = dismissPolicy ?? (closeOnOutside ? 'informational' : 'data-entry');
  const requestDismiss = (source: 'backdrop' | 'escape' | 'close-button') => {
    if (canDismissModal(policy, source)) onClose();
  };
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} data-dismiss-policy={policy} role="dialog" aria-modal="true" aria-labelledby={titleId} className={s.dialog} onMouseDown={event => {
      // A click on the backdrop reports the <dialog> itself as the target; check it fell outside the box.
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) requestDismiss('backdrop');
    }} onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]')).filter(element => element.getClientRects().length > 0);
      const first = controls[0]; const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }} onCancel={event => { event.preventDefault(); requestDismiss('escape'); }}>
    <header><h2 id={titleId}>{title}</h2><button onClick={() => requestDismiss('close-button')} aria-label="Close dialog"><X /></button></header>
    <div className={s.dialogContent}>{children}</div>
  </dialog>;
}
